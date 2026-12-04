'use strict';

// List step definitions: the queues of the staff panel (open, assigned to me, closed), a client's tickets on the
// portal, and the staff panel's search. A list shows the tickets the session may see.

const { When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, waitForValue } = require('./osticket-helpers');

/** Where the session works: 'agent' (the staff panel) or 'client' (the portal). */
function kindOf(world) {
  return (world.osticket && world.osticket.kind) || 'agent';
}

/** The subjects of the list on screen, and what the page says. */
async function readList(world) {
  const page = world.page;
  // The staff panel links each row's ticket twice, its number then its subject; the portal links only the number, and
  // its table has a Subject column.
  const subjects = await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const out = [];
    for (const tr of document.querySelectorAll('table.list tbody tr')) {
      const links = [...tr.querySelectorAll('a[href*="tickets.php?id="]')].map((a) => norm(a.textContent)).filter(Boolean);
      if (links.length > 1) out.push(links[1]);
    }
    const table = document.querySelector('#ticketTable');
    if (table) {
      const at = [...table.querySelectorAll('thead th')].findIndex((th) => /^subject$/i.test(norm(th.textContent)));
      if (at >= 0) for (const tr of table.querySelectorAll('tbody tr')) { const td = tr.children[at]; if (td) out.push(norm(td.textContent)); }
    }
    return out;
  }).catch(() => []);
  const said = tidy(await page.locator('table.list tbody, #ticketTable tbody, #content').first().innerText().catch(() => ''));
  return { subjects: [...new Set(subjects.filter(Boolean))], said };
}

/** Open a queue of the staff panel by the name its menu gives it, through that menu's own link. */
async function openQueue(world, name) {
  await open(world, '/scp/tickets.php');
  const link = world.page.locator('#sub_nav a, nav a', { hasText: new RegExp(`^\\s*${name}\\s*(\\(\\d+\\))?\\s*$`, 'i') }).first();
  const href = await link.getAttribute('href', { timeout: budget(world) }).catch(() => null);
  if (!href) throw friendly({ message: `The staff panel has no queue "${name}".`, hint: 'Its queues: Open, Answered, Overdue, My Tickets, Assigned to Me, Closed, …' });
  await open(world, `/scp/${href.replace(/^\/?(scp\/)?/, '')}`);
  await world.page.locator('table.list').first().waitFor({ state: 'attached', timeout: budget(world) }).catch(() => {});
}

/**
 * Open the open tickets: an agent's "Open" queue of the staff panel (the departments it works in), a client's own open
 * tickets on the portal.
 *
 * Example #1: When I open the open tickets
 * Example #2: When we open the open tickets
 * Example #3: And I open the open tickets
 * Example #4: Given I open the open tickets
 * Example #5: When open the open tickets
 *
 */
When(/^(I |we )*open the open tickets$/, async function (pronounCase) {
  if (kindOf(this) === 'client') await open(this, '/tickets.php?a=search&status=open');
  else await openQueue(this, 'Open');
});

/**
 * Open the closed tickets: the staff panel's "Closed" queue, or a client's closed tickets.
 *
 * Example #1: When I open the closed tickets
 * Example #2: When we open the closed tickets
 * Example #3: And I open the closed tickets
 * Example #4: Given I open the closed tickets
 * Example #5: When open the closed tickets
 *
 */
When(/^(I |we )*open the closed tickets$/, async function (pronounCase) {
  if (kindOf(this) === 'client') await open(this, '/tickets.php?a=search&status=closed');
  else await openQueue(this, 'Closed');
});

/**
 * Open the tickets assigned to the session's agent (the staff panel's "Assigned to Me").
 *
 * Example #1: When I open the tickets assigned to me
 * Example #2: When we open the tickets assigned to me
 * Example #3: And I open the tickets assigned to me
 * Example #4: Given I open the tickets assigned to me
 * Example #5: When open the tickets assigned to me
 *
 */
When(/^(I |we )*open the tickets assigned to me$/, async function (pronounCase) {
  await openQueue(this, 'Assigned to Me');
});

/**
 * Search the tickets with the staff panel's search box. osTicket searches the subjects its cron has indexed: a ticket
 * made a moment ago may not be found until its cron runs (the Workspace's site runs it from the staff panel).
 *
 * Example #1: When I search for "user name"
 * Example #2: When I search for "export"
 * Example #3: And we search for "upload"
 * Example #4: When I search for "Webship nothing matches this"
 * Example #5: When search for "checklist"
 *
 */
When(/^(I |we )*search for "([^"]*)"$/, async function (pronounCase, words) {
  await open(this, '/scp/tickets.php');
  const box = this.page.locator('input[name="query"]').first();
  await box.waitFor({ timeout: budget(this) });
  await box.fill(words);
  await Promise.all([this.page.waitForLoadState('domcontentloaded').catch(() => {}), box.press('Enter')]);
  await this.page.locator('table.list, #content').first().waitFor({ state: 'attached', timeout: budget(this) }).catch(() => {});
});

/**
 * Assert the list on screen shows a ticket by its subject, or does not.
 *
 * Example #1: Then the ticket list should show "The login page does not keep the user name"
 * Example #2: Then the ticket list should not show "The release checklist of the site"
 * Example #3: And the ticket list should show "Webship test list"
 * Example #4: But the ticket list should not show "Attachments larger than 2 MB fail"
 * Example #5: Then the ticket list should show "Exported reports have no date"
 *
 */
Then(/^the ticket list should( not)? show "([^"]*)"$/, async function (notCase, subject) {
  const result = await waitForValue(() => readList(this), (l) => l.subjects.includes(subject) === !notCase, budget(this));
  if (!result.ok) {
    const l = result.value || { subjects: [] };
    throw friendly({
      message: notCase ? `Expected the ticket list not to show "${subject}", but it does.` : `Expected the ticket list to show "${subject}", but it shows ${l.subjects.length ? l.subjects.map((s) => `"${s}"`).join(', ') : 'no ticket'}.`,
      hint: 'A list shows the tickets the session may see: an agent those of its departments, a client its own; the open list leaves out a resolved or closed ticket.',
    });
  }
});

/**
 * Assert the list on screen has no ticket.
 *
 * Example #1: Then the ticket list should be empty
 * Example #2: And the ticket list should be empty
 * Example #3: Then the ticket list should be empty
 * Example #4: But the ticket list should be empty
 * Example #5: Then the ticket list should be empty
 *
 */
Then(/^the ticket list should be empty$/, async function () {
  const result = await waitForValue(() => readList(this), (l) => !l.subjects.length, budget(this));
  if (!result.ok) {
    throw friendly({ message: `Expected the ticket list to be empty, but it shows ${result.value.subjects.map((s) => `"${s}"`).join(', ')}.`, hint: 'An empty list says so ("There are no tickets matching your criteria.", "Your query did not match any records").' });
  }
});
