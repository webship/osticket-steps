'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds the plumbing the steps use and that
// another pack can require instead of copying: the wait budget, friendly errors, URL building, the users registry,
// signing in (agents on the staff panel, clients on the portal; the form, and a session put back), osTicket's editor
// and its dialogs, and the managing agent's browser session of its own for the test content a scenario makes and
// removes (osTicket has no API that reads or deletes tickets: the managing agent uses the site's own pages).
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `smartSettle`, `waitForPageLoad`, `friendly`) so the
// steps behave like the core webship-js steps.

const { gotoUrl, smartSettle, waitForPageLoad, friendly } = require('webship-js/tests/step-definitions/webship');

/**
 * The per-assertion wait budget: `minWaitTime.page` from cucumber.js, at least 10 seconds.
 *
 * @param {object} world
 * @returns {number}
 */
function budget(world) {
  return Math.max((world && world.minWaitTime && world.minWaitTime.page) || 0, 10000);
}

/** Escape a literal string for use in a RegExp. */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A RegExp that matches the whole text (ignoring surrounding space and case). */
function exactly(text) {
  return new RegExp('^\\s*' + escapeRegExp(text) + '\\s*$', 'i');
}

/** Collapse runs of white space and trim. */
function tidy(text) {
  return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
}

/** Run an action and rethrow its failure as a friendly error. */
async function actOrExplain(label, target, fn, hint) {
  try {
    return await fn();
  } catch (err) {
    if (err && err.stack === err.message && /Hint:/.test(err.message)) throw err;
    throw friendly({ action: label, target, cause: err, hint });
  }
}

/**
 * Poll a reader until its value satisfies a test, and return the last value read.
 *
 * @returns {Promise<{ok: boolean, value: *}>}
 */
async function waitForValue(read, test, timeout) {
  const deadline = Date.now() + timeout;
  let value;
  for (;;) {
    try { value = await read(); } catch { value = undefined; }
    if (value !== undefined && test(value)) return { ok: true, value };
    if (Date.now() >= deadline) return { ok: false, value };
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** The site root without a trailing slash. */
function siteRoot(world) {
  return String(world.launchUrl).replace(/\/+$/, '');
}

/** Join the site root and a path with exactly one slash. Absolute URLs pass through. */
function siteUrl(world, url) {
  if (!url) return siteRoot(world);
  if (/^https?:\/\//i.test(url)) return url;
  return siteRoot(world) + '/' + String(url).replace(/^\/+/, '');
}

/**
 * Accept the "leave this page?" question osTicket's forms ask once they were edited, on a page of the run.
 *
 * @param {import('playwright').Page} page
 */
function acceptLeaving(page) {
  if (page.__osticketDialogs) return;
  page.__osticketDialogs = true;
  page.on('dialog', (d) => { if (d.type() === 'beforeunload') d.accept().catch(() => {}); });
}

/** Open a page of the site and wait for it to settle. */
async function open(world, url) {
  acceptLeaving(world.page);
  await gotoUrl(world.page, siteUrl(world, url));
  await world.page.waitForSelector('body', { state: 'attached', timeout: budget(world) });
  await waitForPageLoad(world.page, (world.minWaitTime && world.minWaitTime.page) || 3000);
}

/** The title of the page on screen. */
async function pageTitle(world) {
  return tidy(await world.page.title().catch(() => ''));
}

/** The messages osTicket shows on a page: its notices and its errors (not its stray warnings). */
async function messages(page) {
  return (await page.locator('#msg_notice, #msg_error, #msg_warning').allInnerTexts().catch(() => []))
    .map(tidy).filter((m) => m && !/will no longer have access to the ticket/.test(m));
}

/**
 * A user of the `users` registry in cucumber.js: its user name, its password, the name the site shows, and where it
 * logs in ('agent': the staff panel, 'client': the portal).
 *
 * @returns {{username: string, password: string, name: string, kind: string}}
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const entry = users[handle];
  if (!entry) {
    throw friendly({
      message: `The account "${handle}" is not in the users registry. Known accounts: ${Object.keys(users).join(', ') || '(none)'}.`,
      hint: `Add it to worldParameters.users in cucumber.js: users: { ${handle}: { username: '${handle}', password: process.env.OSTICKET_${handle.toUpperCase()}_PASSWORD, name: '...', kind: 'agent' } }. The account itself is made once by the build of the site, never by a feature.`,
    });
  }
  const password = typeof entry === 'string' ? entry : entry.password;
  if (!password) {
    throw friendly({ message: `The account "${handle}" has no password in the users registry.`, hint: `Set worldParameters.users.${handle}.password in cucumber.js, from an environment variable.` });
  }
  return { username: entry.username || handle, password, name: entry.name || '', kind: entry.kind === 'client' ? 'client' : 'agent' };
}

/**
 * Who the browser's session is, asked of the site without moving the page: an agent ("Welcome, <first name>." on the
 * staff panel) or a client ("<full name> | Profile" on the portal); { kind: '' } for a visitor.
 *
 * @returns {Promise<{kind: string, name: string}>}
 */
async function whoAmI(world, context) {
  const ctx = context || world.context;
  const get = async (url) => {
    const r = await ctx.request.get(siteUrl(world, url), { ignoreHTTPSErrors: true, failOnStatusCode: false }).catch(() => null);
    return r && r.status() === 200 ? r.text().catch(() => '') : '';
  };
  const staff = await get('/scp/index.php');
  const agent = staff.match(/Welcome,\s*<strong>([^<]*)<\/strong>/);
  if (agent && /id="info"/.test(staff)) return { kind: 'agent', name: tidy(agent[1]) };
  const portal = await get('/index.php');
  const client = portal.match(/<p[^>]*>\s*([^<|]+?)\s*\|\s*<a href="[^"]*profile\.php"/);
  if (client && /logout\.php/.test(portal)) return { kind: 'client', name: tidy(client[1].replace(/&nbsp;/g, ' ')) };
  return { kind: '', name: '' };
}

/** Does a session's name stand for an account: the full name, its first name (an agent's header), or the user name. */
function isAccount(who, user) {
  if (!who || !who.kind) return false;
  const name = tidy(who.name).toLowerCase();
  const full = tidy(user.name).toLowerCase();
  return who.kind === user.kind && !!name && (name === full || name === full.split(' ')[0] || name === user.username.toLowerCase());
}

/** Forget the browser's session. */
async function dropSession(world) {
  if (world.page.url() !== 'about:blank') await world.page.goto('about:blank').catch(() => {});
  await world.context.clearCookies();
}

/**
 * Fill and submit a login form with a user name and a password: the staff panel's (/scp/login.php) for an agent, the
 * portal's (/login.php) for a client. It asserts nothing.
 */
async function submitLogin(world, kind, username, password) {
  const page = world.page;
  const client = kind === 'client';
  await open(world, client ? '/login.php' : '/scp/login.php');
  await actOrExplain('fill in the login form for', username, async () => {
    const form = page.locator(client ? 'form#clientLogin' : 'form#login');
    const user = form.locator(client ? 'input[name="luser"]' : 'input[name="userid"]');
    await user.waitFor({ state: 'visible', timeout: budget(world) });
    await user.fill(username);
    await form.locator(client ? 'input[name="lpasswd"]' : 'input[name="passwd"]').fill(password);
    await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), form.locator('[type="submit"]').first().click()]);
  }, client ? 'The portal\'s sign-in form (Email or Username, Password, "Sign In") did not show at /login.php.'
    : 'The staff login form (Email or Username, Password, "Log In") did not show at /scp/login.php.');
  await smartSettle(page, 2000);
}

const sessions = new Map();

/**
 * Sign in with an account of the users registry and make sure the session is that account's: an agent on the staff
 * panel, a client on the portal. The first time in a run through the form; after that its session is put back.
 */
async function signInAs(world, handle) {
  const user = resolveUser(world, handle);
  const key = siteRoot(world) + '|' + handle;
  const home = user.kind === 'client' ? '/tickets.php' : '/scp/index.php';
  world.osticket = Object.assign(world.osticket || {}, { kind: user.kind });
  if (isAccount(await whoAmI(world), user)) {
    if (!world.page.url().startsWith(siteRoot(world))) await open(world, home);
    return;
  }
  await dropSession(world);
  const saved = sessions.get(key);
  if (saved) {
    await world.context.addCookies(saved);
    if (isAccount(await whoAmI(world), user)) { await open(world, home); return; }
    sessions.delete(key);
    await dropSession(world);
  }
  await submitLogin(world, user.kind, user.username, user.password);
  const result = await waitForValue(() => whoAmI(world), (who) => isAccount(who, user), budget(world));
  if (!result.ok) {
    const said = (await messages(world.page)).join(' ') || tidy(await world.page.locator('#login-message, .error').first().innerText({ timeout: 1000 }).catch(() => ''));
    throw friendly({
      message: `Logging in as "${handle}" (user name "${user.username}", ${user.kind === 'client' ? 'on the portal' : 'on the staff panel'}) did not work${said ? `: the site says "${said}"` : `; the page is ${world.page.url()} ("${await pageTitle(world)}")`}.`,
      hint: 'Check the user name, the password and the kind (agent or client) of this account in worldParameters.users of cucumber.js, and that the account exists on the site and is active. osTicket locks an account after several failed logins for a while.',
    });
  }
  sessions.set(key, await world.context.cookies());
  if (!world.page.url().startsWith(siteRoot(world)) || /login\.php/.test(world.page.url())) await open(world, home);
}

// ---------------------------------------------------------------------------
// osTicket's editor and dialogs
// ---------------------------------------------------------------------------

/**
 * Type into a Redactor box of osTicket (the rich text of a reply, a note, a new ticket) and wait until its form's
 * field holds the text: typed before the editor is ready, it is lost.
 *
 * @param {import('playwright').Page} page
 * @param {string} scope - the selector of the form or tab the box is in
 * @param {string} text
 */
async function typeInEditor(world, scope, text) {
  const page = world.page;
  const box = page.locator(`${scope} .redactor-in, ${scope} .redactor-styles[contenteditable="true"]`).first();
  await box.waitFor({ state: 'visible', timeout: budget(world) });
  const sample = text.slice(0, 20);
  const synced = () => page.evaluate(({ s, t }) => [...document.querySelectorAll(`${s} textarea`)].some((x) => x.value.includes(t)), { s: scope, t: sample });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await box.click();
    await page.keyboard.type(text);
    const r = await waitForValue(synced, (v) => v === true, 3000);
    if (r.ok) return;
    // The editor was not ready: clear what may have reached it and type again.
    await box.evaluate((el) => { el.innerHTML = '<p><br></p>'; }).catch(() => {});
    await page.waitForTimeout(500);
  }
  throw new Error(`the editor's text did not reach its form (${scope})`);
}

/**
 * Click a link of osTicket's staff panel that opens a dialog (a status, assign, transfer or delete), wherever it is: a
 * ticket page scrolls itself to its thread and closes a menu opened meanwhile, so the link is clicked as the page's own
 * script would, without moving the mouse.
 */
async function clickAction(world, selector, hasText) {
  const link = world.page.locator(selector, hasText ? { hasText } : undefined).first();
  await link.waitFor({ state: 'attached', timeout: budget(world) });
  await link.evaluate((a) => a.click());
}

/**
 * The dialog on screen: its text, a select of it chosen by the option's label, and its submit button; then osTicket's
 * notice (or error) on the page it answers with.
 *
 * @returns {Promise<string[]>} the messages of the page after the dialog
 */
async function submitDialog(world, { select, label, button } = {}) {
  const page = world.page;
  const dialog = page.locator('.dialog:visible').first();
  await dialog.waitFor({ state: 'visible', timeout: budget(world) });
  if (select) {
    // osTicket loads a dialog's form after the dialog shows: wait for the option asked for.
    const field = page.locator('.dialog:visible select').filter({ has: page.locator('option', { hasText: exactly(label) }) }).first();
    await field.waitFor({ state: 'attached', timeout: budget(world) }).catch(() => {});
    if (!(await field.count())) {
      const offered = await page.locator('.dialog:visible select option').allInnerTexts().catch(() => []);
      throw new Error(`the dialog offers no "${label}" (${offered.map(tidy).filter((o) => o && !/^—/.test(o)).join(', ') || 'nothing'})`);
    }
    const value = await field.locator('option', { hasText: exactly(label) }).first().getAttribute('value');
    await field.selectOption(value);
  }
  const live = page.locator('.dialog:visible').first();
  const submit = button
    ? live.locator(`input[type="submit"][value="${button}"], button[type="submit"]:has-text("${button}")`).first()
    : live.locator('input[type="submit"], button[type="submit"]').first();
  await submit.waitFor({ state: 'visible', timeout: budget(world) });
  await submit.click();
  const r = await waitForValue(() => messages(page), (m) => m.length > 0, budget(world) * 2);
  // The answer may still be on its way to the page osTicket goes to after it.
  await page.waitForLoadState('load', { timeout: budget(world) }).catch(() => {});
  await smartSettle(page, 1000);
  return r.value || [];
}

// ---------------------------------------------------------------------------
// The managing agent: a browser session of its own, through the site's own pages
// ---------------------------------------------------------------------------

const managers = new Map();

/** The managing agents' browser contexts of a run, all of them, and their end. */
const managerContexts = {
  async dispose() {
    for (const m of managers.values()) await m.context.close().catch(() => {});
    managers.clear();
  },
};

/**
 * A page of its own for the managing agent (`worldParameters.manager`), signed in on the staff panel: it makes and
 * removes the test content and finds the tickets the steps name. It never touches the browser's session.
 *
 * @returns {Promise<import('playwright').Page>}
 */
async function managerPage(world) {
  const handle = (world.parameters && world.parameters.manager) || 'owner';
  const key = siteRoot(world) + '|' + handle;
  const known = managers.get(key);
  if (known && !known.page.isClosed()) return known.page;
  const user = resolveUser(world, handle);
  const context = await world.context.browser().newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  acceptLeaving(page);
  page.setDefaultTimeout(budget(world) * 2);
  await page.goto(siteUrl(world, '/scp/login.php'));
  await page.fill('#name', user.username);
  await page.fill('#pass', user.password);
  await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), page.locator('form#login [type="submit"]').first().click()]);
  const ok = await page.locator('#info').waitFor({ timeout: budget(world) * 2 }).then(() => true).catch(() => false);
  if (!ok) {
    await context.close();
    throw friendly({
      message: `The managing agent "${handle}" could not log in on the staff panel of ${siteRoot(world)} for the test content.`,
      hint: 'Check worldParameters.manager and its account in worldParameters.users of cucumber.js. The managing agent works every department and may delete tickets (the owner of the Workspace\'s site does).',
    });
  }
  managers.set(key, { context, page });
  return page;
}

/** The department a step names, else the one of cucumber.js. */
function departmentName(world, which) {
  return String(which || (world.parameters && world.parameters.department) || 'Support');
}

/**
 * The tickets of a subject the managing agent sees in a queue of the staff panel (the open ones, then the closed
 * ones): their number, their internal id, their subject. A queue needs no search index.
 *
 * @returns {Promise<Array<{number: string, id: string, subject: string, closed: boolean}>>}
 */
async function findTickets(world, subject) {
  const page = await managerPage(world);
  const found = [];
  for (const [queue, closed] of [[1, false], [8, true]]) {
    await page.goto(siteUrl(world, `/scp/tickets.php?queue=${queue}`));
    await page.locator('table.list').first().waitFor({ state: 'attached', timeout: budget(world) }).catch(() => {});
    // Each row links its ticket twice: its number first, then its subject.
    const rows = await page.$$eval('table.list tbody tr', (trs) => trs.map((tr) => {
      const links = [...tr.querySelectorAll('a[href*="tickets.php?id="]')];
      if (links.length < 2) return null;
      return { number: links[0].textContent.trim(), id: (links[0].getAttribute('href').match(/id=(\d+)/) || [])[1], subject: links[1].textContent.replace(/\s+/g, ' ').trim() };
    }).filter(Boolean));
    for (const r of rows) if (exactly(subject).test(r.subject)) found.push(Object.assign(r, { closed }));
  }
  return found;
}

/** The one ticket of a subject, as the managing agent finds it: an open one first, else the newest. */
async function ticketNamed(world, subject) {
  const found = await findTickets(world, subject);
  if (!found.length) throw friendly({ message: `There is no ticket "${subject}" the managing agent can find.`, hint: 'Make it first with Given there is a ticket "…", or name a ticket of the sample content.' });
  return found.find((t) => !t.closed) || found[0];
}

/** Remember a ticket a scenario made, by its subject, so it goes after the scenario. */
function remember(world, subject) {
  world.osticket = world.osticket || {};
  world.osticket.made = world.osticket.made || new Set();
  world.osticket.made.add(String(subject));
}

/**
 * Delete a ticket for good with osTicket's own "Delete Ticket", as the managing agent.
 *
 * @param {{id: string, number: string}} ticket
 */
async function deleteTicket(world, ticket) {
  const page = await managerPage(world);
  await page.goto(siteUrl(world, `/scp/tickets.php?id=${ticket.id}`));
  await page.locator('table.ticket_info').first().waitFor({ timeout: budget(world) * 2 });
  const link = page.locator('#action-dropdown-more a', { hasText: 'Delete Ticket' }).first();
  if (!(await link.count())) throw friendly({ message: `The managing agent may not delete the ticket #${ticket.number}.`, hint: 'The managing agent must have the Delete permission in the ticket\'s department (the owner of the Workspace\'s site has it).' });
  await link.evaluate((a) => a.click());
  const dialog = page.locator('.dialog:visible').first();
  await dialog.waitFor({ timeout: budget(world) });
  await dialog.locator('input[type="submit"], button[type="submit"]').first().click();
  await page.locator('#msg_notice, #msg_error').first().waitFor({ timeout: budget(world) * 2 });
}

/**
 * Open a ticket on the client portal as a guest (a browser context of its own, no session), with an address and a name,
 * in the help topic General Inquiry. With an address of a registered client the ticket is that client's.
 */
async function openAsGuest(world, { email, name, subject, message }) {
  const context = await world.context.browser().newContext({ ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage();
    acceptLeaving(page);
    page.setDefaultTimeout(budget(world) * 2);
    await page.goto(siteUrl(world, '/open.php'));
    await fillNewTicket({ page, minWaitTime: world.minWaitTime }, { email, name, subject, message });
    const said = tidy(await page.locator('#content').innerText().catch(() => ''));
    if (!/Support ticket request created/.test(said)) throw new Error(`the portal answered "${said.slice(0, 160)}"`);
  } finally {
    await context.close();
  }
}

/**
 * Fill the portal's "Open a New Ticket" form and submit it: the contact fields when the form has them (a guest), the
 * help topic, the issue summary and its details.
 */
async function fillNewTicket(world, { email, name, subject, message, topic }) {
  const page = world.page;
  const form = page.locator('#ticketForm');
  await form.waitFor({ timeout: budget(world) });
  const fill = async (label, value) => {
    if (!value) return;
    const row = form.locator('tr', { hasText: label }).locator('input[type="text"], input[type="email"], input:not([type])').first();
    if (await row.count()) await row.fill(value);
  };
  await fill('Email Address', email);
  await fill('Full Name', name);
  const select = form.locator('select[name="topicId"]');
  const option = await select.locator('option', { hasText: exactly(topic || 'General Inquiry') }).first().getAttribute('value');
  if (await select.inputValue() !== option) {
    await Promise.all([page.waitForResponse((r) => /help-topic/.test(r.url()), { timeout: budget(world) }).catch(() => {}), select.selectOption(option)]);
  }
  const summary = form.locator('tr', { hasText: 'Issue Summary' }).locator('input').first();
  await summary.waitFor({ timeout: budget(world) });
  await summary.fill(subject);
  await typeInEditor(world, '#ticketForm', message || 'Made by a test scenario; it goes after the scenario.');
  await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), form.locator('[type="submit"]').first().click()]);
  await smartSettle(page, 2000);
}

/** Move a ticket to another department as the managing agent (osTicket's Transfer). */
async function transferAsManager(world, ticket, department) {
  const page = await managerPage(world);
  await page.goto(siteUrl(world, `/scp/tickets.php?id=${ticket.id}`));
  await page.locator('table.ticket_info').first().waitFor({ timeout: budget(world) * 2 });
  await page.locator(`a[href="#tickets/${ticket.id}/transfer"]`).first().evaluate((a) => a.click());
  const said = await submitDialog({ page, minWaitTime: world.minWaitTime }, { select: true, label: department, button: 'Transfer' });
  if (!said.some((m) => /transferred|Ticket transferred|successfully/i.test(m))) throw new Error(`the transfer said "${said.join(' ')}"`);
}

module.exports = {
  budget,
  escapeRegExp,
  exactly,
  tidy,
  actOrExplain,
  waitForValue,
  siteRoot,
  siteUrl,
  acceptLeaving,
  open,
  pageTitle,
  messages,
  resolveUser,
  whoAmI,
  isAccount,
  dropSession,
  submitLogin,
  signInAs,
  typeInEditor,
  clickAction,
  submitDialog,
  managerPage,
  managerContexts,
  departmentName,
  findTickets,
  ticketNamed,
  remember,
  deleteTicket,
  openAsGuest,
  fillNewTicket,
  transferAsManager,
};
