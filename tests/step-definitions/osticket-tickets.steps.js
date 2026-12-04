'use strict';

// Ticket step definitions: the test content a scenario makes and removes (a guest's ticket on the portal, moved by the
// managing agent when the step names a department, and deleted after the scenario with osTicket's own Delete Ticket),
// opening a ticket on the portal, one ticket and what a person does on it (a reply, an internal note, its status, its
// assignee, its department), what it shows, and what an account may not see or do.
//
// osTicket's staff panel moves between pages without loading them (pjax), and a ticket page scrolls itself to its
// thread after loading: the steps wait for the page's own content, and open osTicket's dialogs as its own script does.
//
// Name test content "Webship test …": the Workspace's `cmd-tools-osticket-cli.sh <site> --tidy` removes what a stopped
// run left.

const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const { smartSettle, friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, exactly, tidy, open, pageTitle, messages, actOrExplain, waitForValue, typeInEditor, clickAction, submitDialog,
  departmentName, findTickets, ticketNamed, remember, deleteTicket, openAsGuest, fillNewTicket, transferAsManager,
  managerContexts,
} = require('./osticket-helpers');

/** Where the session works: 'agent' (the staff panel) or 'client' (the portal). */
function kindOf(world) {
  return (world.osticket && world.osticket.kind) || 'agent';
}

/** The ticket on screen, or a friendly error. */
function current(world) {
  const t = world.osticket && world.osticket.ticket;
  if (!t) throw friendly({ message: 'No ticket is open.', hint: 'Open one first with When I open the ticket "…".' });
  return t;
}

/** Open a ticket's page for the session: the staff panel's, or the portal's. */
async function showTicket(world, ticket) {
  world.osticket = Object.assign(world.osticket || {}, { ticket });
  if (kindOf(world) === 'client') {
    await open(world, `/tickets.php?id=${ticket.id}`);
  } else {
    // A navigation the page was still making (a dialog's answer) cuts the first one short: once more.
    await open(world, `/scp/tickets.php?id=${ticket.id}`).catch(async () => { await world.page.waitForTimeout(1000); await open(world, `/scp/tickets.php?id=${ticket.id}`); });
    await world.page.locator('table.ticket_info, #msg_error').first().waitFor({ timeout: budget(world) * 2 }).catch(() => {});
  }
}

/** The value of a row of a ticket's information ("Status", "Department", "Assigned To"; on the portal "Ticket Status"). */
async function info(world, label) {
  return world.page.evaluate((l) => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const want = [l, `Ticket ${l}`].map((x) => `${x}:`.toLowerCase());
    for (const th of document.querySelectorAll('table.ticket_info th, #ticketInfo th, table.infoTable th, table th')) {
      if (want.includes(norm(th.textContent).toLowerCase())) {
        const td = th.nextElementSibling;
        if (td) return norm(td.textContent);
      }
    }
    return '';
  }, label);
}

/** The thread on screen: each entry's kind (message, response, note), its author and its text. */
async function thread(world) {
  return world.page.$$eval('.thread-entry', (entries) => entries.map((e) => {
    const kind = ['message', 'response', 'note'].find((k) => e.classList.contains(k)) || '';
    const header = e.querySelector('.header, .thread-info, .title') || e;
    const author = (header.querySelector('b, strong, .name') || header).textContent.replace(/\s+/g, ' ').trim();
    const body = (e.querySelector('.thread-body, .body') || e).textContent.replace(/\s+/g, ' ').trim();
    return { kind, author, header: header.textContent.replace(/\s+/g, ' ').trim(), body };
  }));
}

// ---------------------------------------------------------------------------
// Test content
// ---------------------------------------------------------------------------

/**
 * Make a ticket as a guest of the portal (the help topic General Inquiry, so the department of cucumber.js), from an
 * address of its own, or a client's of the users registry; with a department named, the managing agent transfers it
 * there. A ticket of the subject left by a stopped run goes first. It goes after the scenario.
 *
 * Example #1: Given there is a ticket "Webship test reply"
 * Example #2: Given there is a ticket "Webship test client" from the "requester" user
 * Example #3: Given there is a ticket "Webship test maintenance" in the department "Maintenance"
 * Example #4: And there is a ticket "Webship test sales" in the department "Sales"
 * Example #5: Given there is a ticket "Webship test list"
 *
 */
Given(/^there is a ticket "([^"]*)"(?: from the "([^"]*)" user)?(?: in the department "([^"]*)")?$/, async function (subject, handle, which) {
  for (const old of await findTickets(this, subject)) await deleteTicket(this, old);
  let email = 'webship.test@example.com';
  let name = 'Webship Test';
  if (handle) {
    const users = (this.parameters && this.parameters.users) || {};
    const u = users[handle];
    if (!u || u.kind !== 'client') throw friendly({ message: `"${handle}" is not a client of the users registry.`, hint: 'A ticket comes from a client: name one with kind: \'client\' in worldParameters.users.' });
    email = u.email || `${u.username}@example.com`;
    name = u.name || u.username;
  }
  remember(this, subject);
  await actOrExplain('make the ticket', subject, () => openAsGuest(this, { email, name, subject, message: 'Made by a test scenario; it goes after the scenario.' }),
    'The portal\'s "Open a New Ticket" form (Email Address, Full Name, Help Topic, Issue Summary and its details) made it.');
  const result = await waitForValue(() => findTickets(this, subject), (l) => l.length > 0, budget(this));
  if (!result.ok) throw friendly({ message: `The ticket "${subject}" was made, but the managing agent does not find it in the queues.`, hint: 'The managing agent must work the department of the help topic General Inquiry.' });
  let ticket = result.value[0];
  if (which && !exactly(departmentName(this, null)).test(which)) {
    await actOrExplain('move the ticket to', which, () => transferAsManager(this, ticket, which), 'The managing agent transfers a ticket to the department through the ticket\'s Department.');
  }
  this.osticket = Object.assign(this.osticket || {}, { ticket });
});

/**
 * Make sure there is no ticket of the subject: one there is deleted, as the managing agent.
 *
 * Example #1: Given there is no ticket "Webship test new"
 * Example #2: Given there is no ticket "Webship test portal"
 * Example #3: And there is no ticket "Webship test opened"
 * Example #4: Then there is no ticket "Webship test new"
 * Example #5: Given there is no ticket "Webship test client"
 *
 */
Given(/^there is no ticket "([^"]*)"$/, async function (subject) {
  for (const old of await findTickets(this, subject)) await deleteTicket(this, old);
});

// ---------------------------------------------------------------------------
// Opening a ticket on the portal
// ---------------------------------------------------------------------------

/**
 * Open a new ticket through the portal's "Open a New Ticket" form: a signed-in client's (it lands on the ticket), or a
 * guest's with its address and name. The help topic is General Inquiry unless the step names one. It goes after the
 * scenario.
 *
 * Example #1: When I open a new ticket "Webship test opened"
 * Example #2: When I open a new ticket "Webship test opened" with the message "The page title shows the old name."
 * Example #3: When I open a new ticket "Webship test topic" in the help topic "Report a Problem"
 * Example #4: When I open a new ticket "Webship test guest" as "Webship Guest" from "webship.guest@example.com"
 * Example #5: And we open a new ticket "Webship test opened"
 *
 */
When(/^(I |we )*open a new ticket "([^"]*)"(?: in the help topic "([^"]*)")?(?: as "([^"]*)" from "([^"]*)")?(?: with the message "([^"]*)")?$/, async function (pronounCase, subject, topic, name, email, message) {
  remember(this, subject);
  await open(this, '/open.php');
  await actOrExplain('open the ticket', subject, () => fillNewTicket(this, { email, name, subject, message, topic }),
    'The portal\'s "Open a New Ticket" form: Email Address and Full Name for a guest, the Help Topic, its Issue Summary and its details, and "Create Ticket".');
  const said = tidy(await this.page.locator('#content').innerText().catch(() => ''));
  const errors = (await messages(this.page)).filter((m) => /unable|error|required/i.test(m));
  if (errors.length) throw friendly({ message: `The portal did not open the ticket "${subject}": ${errors.join(' ')}`, hint: 'Each required field of the form must be filled; the help topic loads the issue fields.' });
  const m = this.page.url().match(/tickets\.php\?id=(\d+)/);
  const number = (said.match(new RegExp(`${subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*#([0-9A-Za-z-]+)`)) || [])[1] || '';
  this.osticket = Object.assign(this.osticket || {}, { ticket: m ? { id: m[1], number, subject } : null, kind: m ? 'client' : kindOf(this) });
});

/**
 * Assert the portal said the ticket was made: a guest's "Support ticket request created", or a client's new ticket on
 * screen.
 *
 * Example #1: Then the ticket should be opened
 * Example #2: And the ticket should be opened
 * Example #3: Then the ticket should be opened
 * Example #4: Then the ticket should be opened
 * Example #5: Then the ticket should be opened
 *
 */
Then(/^the ticket should be opened$/, async function () {
  const said = tidy(await this.page.locator('#content').innerText().catch(() => ''));
  if (!/Support ticket request created/.test(said) && !/\/tickets\.php\?id=\d+/.test(this.page.url())) {
    throw friendly({ message: `Expected the portal to say the ticket was made, but the page is "${await pageTitle(this)}" (${said.slice(0, 120)}).`, hint: 'A guest\'s ticket answers "Support ticket request created"; a signed-in client lands on its new ticket.' });
  }
});

// ---------------------------------------------------------------------------
// One ticket
// ---------------------------------------------------------------------------

/**
 * Open a ticket by its subject (found by the managing agent: an open one first), on the staff panel for an agent, on
 * the portal for a client.
 *
 * Example #1: When I open the ticket "Webship test reply"
 * Example #2: When I open the ticket "The login page does not keep the user name"
 * Example #3: And we open the ticket "Exported reports have no date"
 * Example #4: Given I open the ticket "Webship test status"
 * Example #5: When open the ticket "The upload error page has no way back"
 *
 */
When(/^(I |we )*open the ticket "([^"]*)"$/, async function (pronounCase, subject) {
  const t = await ticketNamed(this, subject);
  await showTicket(this, t);
  const refused = (await messages(this.page)).find((m) => /Access denied|Unknown or invalid ticket/i.test(m));
  if (refused) throw friendly({ message: `The site refused the ticket "${subject}" (#${t.number}): ${refused}`, hint: 'To assert a refusal, use Then I should be refused the ticket "…".' });
});

/**
 * Reply to the open ticket: an agent's "Post Reply" (mailed to the client), a client's "Post a Reply".
 *
 * Example #1: When I reply "Checked on the test site" to the ticket
 * Example #2: When I reply "It happens in every browser" to the ticket
 * Example #3: And we reply "Fixed in the export" to the ticket
 * Example #4: When I reply "Thank you" to the ticket
 * Example #5: When reply "Checked on the test site" to the ticket
 *
 */
When(/^(I |we )*reply "([^"]*)" to the ticket$/, async function (pronounCase, text) {
  const t = current(this);
  await actOrExplain('reply to the ticket', text, async () => {
    if (kindOf(this) === 'client') {
      await typeInEditor(this, 'form#reply', text);
      await Promise.all([this.page.waitForLoadState('domcontentloaded').catch(() => {}), this.page.locator('form#reply [type="submit"]').first().click()]);
    } else {
      const tab = this.page.locator('a[href="#reply"]').first();
      if (!(await tab.count())) throw friendly({ message: `There is no "Post Reply" on the ticket #${t.number} for this agent.`, hint: 'An agent whose role may not reply (View only) has no Post Reply; use Then I should not be able to reply to the ticket.' });
      await tab.click();
      await typeInEditor(this, '#reply', text);
      await this.page.locator('#reply [type="submit"]').first().click();
    }
    await waitForValue(() => messages(this.page), (m) => m.length > 0, budget(this) * 2);
  }, 'The reply box is a rich text box; the site answers on the ticket\'s page ("Reply posted successfully", "Message Posted Successfully").');
  await smartSettle(this.page, 1500);
  await showTicket(this, t);
});

/**
 * Post an internal note on the open ticket, as an agent: the agents see it, the client does not.
 *
 * Example #1: When I post the internal note "The form forgets the field" on the ticket
 * Example #2: When I post the internal note "Seen again today" on the ticket
 * Example #3: And we post the internal note "Only the agents see this" on the ticket
 * Example #4: When I post the internal note "Waiting for the client" on the ticket
 * Example #5: When post the internal note "Checked" on the ticket
 *
 */
When(/^(I |we )*post the internal note "([^"]*)" on the ticket$/, async function (pronounCase, text) {
  const t = current(this);
  await actOrExplain('post the internal note', text, async () => {
    await this.page.locator('a[href="#note"]').first().click();
    await typeInEditor(this, '#note', text);
    await this.page.locator('#note [type="submit"]').first().click();
    await waitForValue(() => messages(this.page), (m) => m.length > 0, budget(this) * 2);
  }, 'The ticket\'s "Post Internal Note" tab has a rich text box and its "Post Internal Note" button.');
  await smartSettle(this.page, 1500);
  await showTicket(this, t);
});

/**
 * Set the status of the open ticket as an agent: osTicket's status menu (Open, Resolved, Closed) and its dialog.
 *
 * Example #1: When I set the status of the ticket to "Resolved"
 * Example #2: When I set the status of the ticket to "Closed"
 * Example #3: And we set the status of the ticket to "Open"
 * Example #4: When I set the status of the ticket to "Resolved"
 * Example #5: When set the status of the ticket to "Closed"
 *
 */
When(/^(I |we )*set the status of the ticket to "([^"]*)"$/, async function (pronounCase, status) {
  const t = current(this);
  let said = [];
  await actOrExplain('set the status of the ticket to', status, async () => {
    const item = this.page.locator('#action-dropdown-statuses a', { hasText: exactly(status) });
    if (!(await item.count())) {
      const offered = (await this.page.locator('#action-dropdown-statuses a').allInnerTexts().catch(() => [])).map(tidy).filter(Boolean);
      throw new Error(`the status menu offers no "${status}" (${offered.join(', ') || 'no status menu for this agent'})`);
    }
    await clickAction(this, '#action-dropdown-statuses a', exactly(status));
    said = await submitDialog(this, {});
  }, 'The ticket\'s Status opens a menu of the statuses it may take; each opens a dialog ("Close", "Open"). An agent whose role may not close tickets has no such menu.');
  if (said.some((m) => /denied|unable|not/i.test(m) && !/changed/i.test(m))) throw friendly({ message: `The site refused to set the status of #${t.number} to ${status}: ${said.join(' ')}`, hint: 'Closing a ticket needs the Close permission in its department.' });
  await showTicket(this, t);
});

/**
 * Assign the open ticket to an agent (by the name the site shows), as an agent: osTicket's Assign dialog.
 *
 * Example #1: When I assign the ticket to "Developer Test"
 * Example #2: When I assign the ticket to "Owner Test"
 * Example #3: And we assign the ticket to "Developer Test"
 * Example #4: When I assign the ticket to "Viewer Test"
 * Example #5: When assign the ticket to "Owner Test"
 *
 */
When(/^(I |we )*assign the ticket to "([^"]*)"$/, async function (pronounCase, who) {
  const t = current(this);
  await actOrExplain('assign the ticket to', who, async () => {
    // The Assign menu's "Agent": its dialog lists the agents ("Assign to an Agent").
    const link = this.page.locator(`a[href="#tickets/${t.id}/assign/agents"]`);
    if (!(await link.count())) throw new Error('the ticket has no Assign for this agent');
    await link.first().evaluate((a) => a.click());
    await submitDialog(this, { select: true, label: who, button: 'Assign' });
  }, 'The ticket\'s Assign menu has "Agent", whose dialog ("Assign to an Agent") lists the agents in its Assignee. An agent whose role may not assign has no such menu.');
  await showTicket(this, t);
});

/**
 * Transfer the open ticket to another department, as an agent: osTicket's Transfer dialog.
 *
 * Example #1: When I transfer the ticket to the department "Maintenance"
 * Example #2: When I transfer the ticket to the department "Support"
 * Example #3: And we transfer the ticket to the department "Sales"
 * Example #4: When I transfer the ticket to the department "Maintenance"
 * Example #5: When transfer the ticket to the department "Support"
 *
 */
When(/^(I |we )*transfer the ticket to the department "([^"]*)"$/, async function (pronounCase, department) {
  const t = current(this);
  await actOrExplain('transfer the ticket to', department, async () => {
    const link = this.page.locator(`a[href="#tickets/${t.id}/transfer"]`);
    if (!(await link.count())) throw new Error('the ticket has no Transfer for this agent');
    await link.first().evaluate((a) => a.click());
    await submitDialog(this, { select: true, label: department, button: 'Transfer' });
  }, 'The ticket\'s Department opens the Transfer dialog with the departments.');
  await showTicket(this, t);
});

/**
 * Assert the status of the open ticket (as the staff panel or the portal shows it).
 *
 * Example #1: Then the status of the ticket should be "Open"
 * Example #2: Then the status of the ticket should be "Resolved"
 * Example #3: And the status of the ticket should be "Closed"
 * Example #4: Then the status of the ticket should be "Open"
 * Example #5: Then the status of the ticket should be "Resolved"
 *
 */
Then(/^the status of the ticket should be "([^"]*)"$/, async function (status) {
  current(this);
  const result = await waitForValue(() => info(this, 'Status'), (v) => exactly(status).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the ticket to be "${status}", but it is "${result.value || 'not shown'}".`, hint: 'The ticket\'s information shows its Status (on the portal, Ticket Status).' });
});

/**
 * Assert the department of the open ticket.
 *
 * Example #1: Then the department of the ticket should be "Support"
 * Example #2: Then the department of the ticket should be "Maintenance"
 * Example #3: And the department of the ticket should be "Sales"
 * Example #4: Then the department of the ticket should be "Support"
 * Example #5: Then the department of the ticket should be "Maintenance"
 *
 */
Then(/^the department of the ticket should be "([^"]*)"$/, async function (department) {
  current(this);
  const result = await waitForValue(() => info(this, 'Department'), (v) => exactly(department).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the ticket to be in the department "${department}", but it is in "${result.value || 'none shown'}".`, hint: 'The ticket\'s information shows its Department.' });
});

/**
 * Assert who the open ticket is assigned to (the name the staff panel shows), or that nobody is.
 *
 * Example #1: Then the ticket should be assigned to "Developer Test"
 * Example #2: Then the ticket should be assigned to "Owner Test"
 * Example #3: And the ticket should not be assigned
 * Example #4: Then the ticket should not be assigned
 * Example #5: Then the ticket should be assigned to "Developer Test"
 *
 */
Then(/^the ticket should (?:be assigned to "([^"]*)"|not be assigned)$/, async function (who) {
  current(this);
  const test = who ? (v) => exactly(who).test(v) : (v) => /Unassigned/i.test(v) || v === '';
  const result = await waitForValue(() => info(this, 'Assigned To'), test, budget(this));
  if (!result.ok) throw friendly({ message: who ? `Expected the ticket to be assigned to ${who}, but it is "${result.value || 'not shown'}".` : `Expected nobody to be assigned the ticket, but it is ${result.value}.`, hint: 'The staff panel\'s ticket information shows Assigned To ("— Unassigned —" for nobody).' });
});

/**
 * Assert the open ticket's thread shows an entry that holds the text: a reply (an agent's response), an internal note,
 * or a message (the client's), by the author of that name.
 *
 * Example #1: Then the ticket should show the reply "Checked on the test site" by "Developer Test"
 * Example #2: Then the ticket should show the internal note "The form forgets the field" by "Developer Test"
 * Example #3: And the ticket should show the message "It happens in every browser" by "Requester Test"
 * Example #4: Then the ticket should show the reply "Reproduced on the test site." by "Developer Test"
 * Example #5: Then the ticket should show the internal note "The session cookie is set too late." by "Owner Test"
 *
 */
Then(/^the ticket should show the (reply|internal note|message) "([^"]*)" by "([^"]*)"$/, async function (kind, text, who) {
  current(this);
  const k = kind === 'reply' ? 'response' : kind === 'internal note' ? 'note' : 'message';
  const result = await waitForValue(() => thread(this), (list) => list.some((e) => e.kind === k && e.author.toLowerCase().includes(who.toLowerCase()) && e.body.includes(text)), budget(this));
  if (!result.ok) {
    const seen = (result.value || []).map((e) => `${e.kind} by ${e.author}`).join('; ');
    throw friendly({ message: `Expected the ticket's thread to show the ${kind} "${text}" by ${who}${seen ? `, but it shows: ${seen}` : ''}.`, hint: 'The thread shows the client\'s messages, the agents\' replies and (to agents only) the internal notes, each with "<name> posted".' });
  }
});

/**
 * Assert the open ticket's page does not show a text: what the client may not read (an internal note).
 *
 * Example #1: Then the ticket should not show "The session cookie is set too late."
 * Example #2: Then the ticket should not show "Only the agents see this"
 * Example #3: And the ticket should not show "The form forgets the field"
 * Example #4: But the ticket should not show "Seen again today"
 * Example #5: Then the ticket should not show "The session cookie is set too late."
 *
 */
Then(/^the ticket should not show "([^"]*)"$/, async function (text) {
  current(this);
  await smartSettle(this.page, 1000);
  const shown = tidy(await this.page.locator('body').innerText().catch(() => ''));
  if (shown.includes(text)) throw friendly({ message: `Expected the ticket's page not to show "${text}", but it does.`, hint: 'The portal shows a client the messages and replies of its ticket, never the internal notes.' });
});

/**
 * Assert that the session may not reply to the open ticket: the staff panel offers this agent no "Post Reply".
 *
 * Example #1: Then I should not be able to reply to the ticket
 * Example #2: Then we should not be able to reply to the ticket
 * Example #3: And I should not be able to reply to the ticket
 * Example #4: But I should not be able to reply to the ticket
 * Example #5: Then should not be able to reply to the ticket
 *
 */
Then(/^(I |we )*should not be able to reply to the ticket$/, async function (pronounCase) {
  current(this);
  await this.page.locator('table.ticket_info').first().waitFor({ timeout: budget(this) }).catch(() => {});
  if (await this.page.locator('a[href="#reply"]').count()) throw friendly({ message: 'Expected no "Post Reply" on the ticket, but it is there.', hint: 'An agent whose role may reply (All Access, Expanded Access) has Post Reply; View only has none.' });
});

/**
 * Open a ticket by its subject (found by the managing agent) and assert that the site refuses it to the session: an
 * agent's "Access denied" (a department it has no access to), a client's "Unknown or invalid ticket ID." (not its
 * own).
 *
 * Example #1: Then I should be refused the ticket "The release checklist of the site"
 * Example #2: Then we should be refused the ticket "Webship test sales"
 * Example #3: And I should be refused the ticket "The upload error page has no way back"
 * Example #4: But I should be refused the ticket "Webship test private"
 * Example #5: Then should be refused the ticket "The release checklist of the site"
 *
 */
Then(/^(I |we )*should be refused the ticket "([^"]*)"$/, async function (pronounCase, subject) {
  const t = await ticketNamed(this, subject);
  await showTicket(this, t);
  const result = await waitForValue(() => messages(this.page), (m) => m.some((x) => /Access denied|Unknown or invalid ticket/i.test(x)), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the ticket #${t.number} ("${subject}") to be refused, but the page is "${await pageTitle(this)}".`, hint: 'osTicket refuses an agent a department it has no access to, and a client a ticket that is not its own.' });
});

// ---------------------------------------------------------------------------
// After a scenario
// ---------------------------------------------------------------------------

// The tickets a scenario made, deleted by the managing agent with osTicket's own Delete Ticket. A failure to remove one
// is reported but does not fail the scenario; the Workspace's --tidy removes what is left.
After(async function () {
  const made = this.osticket && this.osticket.made;
  if (!made || !made.size) return;
  for (const subject of made) {
    try {
      for (const t of await findTickets(this, subject)) await deleteTicket(this, t);
    } catch (err) { console.warn(`The ticket "${subject}" a scenario made could not be removed: ${err.message}`); }
  }
  made.clear();
});

AfterAll(async function () {
  await managerContexts.dispose();
});
