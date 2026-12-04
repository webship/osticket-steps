'use strict';

// Session step definitions: logging in with the users registry (agents on the staff panel, clients on the portal), the
// login forms and their refusal, logging out, who the session is, and a refusal of the site (a message on the page it
// answers with).
//
// The other step files: osticket-tickets.steps.js (test content, opening a ticket, one ticket and what a person does on
// it, what an account may not see or do) and osticket-lists.steps.js (the queues, the client's tickets, the search).

const { Given, When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, pageTitle, messages, waitForValue, resolveUser, whoAmI, isAccount, dropSession, submitLogin, signInAs } = require('./osticket-helpers');

/**
 * Log in with an account of the users registry in cucumber.js (`worldParameters.users`), by its handle, and make sure
 * the session is that account's: an agent on the staff panel, a client on the portal. The first time in a run the
 * account goes through the form; after that its session is put back.
 *
 * Example #1: Given I am a logged in user with the "developer" user
 * Example #2: Given I am a logged in user with the "owner" user
 * Example #3: Given we are a logged in user with the "requester" user
 * Example #4: And I am a logged in user with the "viewer" user
 * Example #5: When I am a logged in user with the "developer" user
 *
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  await signInAs(this, handle);
});

/**
 * Log in through the form with the user name and the password of an account of the users registry (the staff panel's
 * form for an agent, the portal's for a client), and assert nothing: the step to use when the scenario is about the
 * login itself.
 *
 * Example #1: When I log in with the "developer" user
 * Example #2: When I log in with the "requester" user
 * Example #3: When we log in with the "owner" user
 * Example #4: And I log in with the "viewer" user
 * Example #5: When log in with the "developer" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = resolveUser(this, handle);
  await dropSession(this);
  this.osticket = Object.assign(this.osticket || {}, { kind: user.kind });
  await submitLogin(this, user.kind, user.username, user.password);
});

/**
 * Fill in the staff panel's login form (or, with "to the portal", the client portal's) with a user name and a password
 * as typed in the step, and submit it. It asserts nothing. osTicket locks an account after several failed logins for a
 * while: refuse the login of an account the next scenarios do not need, or few times.
 *
 * Example #1: When I log in as "developer" with the password "not-the-right-password"
 * Example #2: When I log in to the portal as "requester" with the password "wrong"
 * Example #3: When we log in as "nobody" with the password "whatever"
 * Example #4: And I log in to the portal as "nobody@example.com" with the password "x"
 * Example #5: When log in as "viewer" with the password "wrong-password"
 *
 */
When(/^(I |we )*log in (to the portal )?as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, portal, login, password) {
  await dropSession(this);
  const kind = portal ? 'client' : 'agent';
  this.osticket = Object.assign(this.osticket || {}, { kind });
  await submitLogin(this, kind, login, password);
});

/**
 * Forget the browser's session: a visitor.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await dropSession(this);
});

/**
 * Log out through the site (the staff panel's "Log Out", or the portal's "Sign Out"), and wait until the session is a
 * visitor's.
 *
 * Example #1: When I log out
 * Example #2: When we log out
 * Example #3: And I log out
 * Example #4: Then I log out
 * Example #5: When log out
 *
 */
When(/^(I |we )*log out$/, async function (pronounCase) {
  const who = await whoAmI(this);
  if (!who.kind) return;
  await open(this, who.kind === 'agent' ? '/scp/index.php' : '/index.php');
  const link = who.kind === 'agent' ? this.page.locator('#info a', { hasText: 'Log Out' }) : this.page.locator('#header a', { hasText: 'Sign Out' });
  await Promise.all([this.page.waitForLoadState('domcontentloaded').catch(() => {}), link.first().click()]);
  const result = await waitForValue(() => whoAmI(this), (w) => !w.kind, budget(this));
  if (!result.ok) throw friendly({ message: 'Logged out, but the session is still an account\'s.', hint: who.kind === 'agent' ? 'The staff panel\'s header has "Log Out".' : 'The portal\'s header has "Sign Out".' });
});

/**
 * Assert who the session is: an account's name as the site shows it (an agent's first name in "Welcome, …", a
 * client's full name), its full name, or a handle of the users registry.
 *
 * Example #1: Then I should be logged in as "Developer Test"
 * Example #2: Then I should be logged in as "Requester Test"
 * Example #3: And I should be logged in as "developer"
 * Example #4: Then we should be logged in as "owner"
 * Example #5: Then should be logged in as "Viewer Test"
 *
 */
Then(/^(I |we )*should be logged in as "([^"]*)"$/, async function (pronounCase, who) {
  const users = (this.parameters && this.parameters.users) || {};
  const user = users[who] ? resolveUser(this, who) : null;
  const want = (w) => {
    if (!w || !w.kind) return false;
    if (user) return isAccount(w, user);
    const name = tidy(w.name).toLowerCase();
    return name === who.toLowerCase() || name === who.toLowerCase().split(' ')[0];
  };
  const result = await waitForValue(() => whoAmI(this), want, budget(this));
  if (!result.ok) {
    const w = result.value || {};
    throw friendly({
      message: w.kind ? `Expected the session to be "${who}", but it is ${w.kind === 'agent' ? 'the agent' : 'the client'} "${w.name}".` : `Expected the session to be "${who}", but nobody is logged in.`,
      hint: 'The staff panel shows an agent\'s first name ("Welcome, Developer."), the portal a client\'s full name.',
    });
  }
});

/**
 * Assert that nobody is logged in: neither an agent nor a client.
 *
 * Example #1: Then I should not be logged in
 * Example #2: Then we should not be logged in
 * Example #3: And I should not be logged in
 * Example #4: But I should not be logged in
 * Example #5: Then should not be logged in
 *
 */
Then(/^(I |we )*should not be logged in$/, async function (pronounCase) {
  const result = await waitForValue(() => whoAmI(this), (w) => !w.kind, budget(this));
  if (!result.ok) throw friendly({ message: `Expected nobody to be logged in, but the session is "${result.value.name}"'s.`, hint: 'Use Given I am not logged in, or log out first.' });
});

/**
 * Assert that the login just submitted was refused with a message: the staff panel says "Access denied", the portal
 * "Access Denied" or "Invalid username or password".
 *
 * Example #1: Then the login should be refused with "Access denied"
 * Example #2: Then the login should be refused with "Access Denied"
 * Example #3: And the login should be refused with "denied"
 * Example #4: Then the login should be refused with "Access denied"
 * Example #5: Then the login should be refused with "Invalid username or password"
 *
 */
Then(/^the login should be refused with "([^"]*)"$/, async function (text) {
  const read = async () => `${tidy(await this.page.locator('#login-message, #msg_error, .error, form#clientLogin').allInnerTexts().then((t) => t.join(' ')).catch(() => ''))}`;
  const result = await waitForValue(read, (v) => v.toLowerCase().includes(text.toLowerCase()), budget(this));
  if (!result.ok || /\/scp\/index\.php|\/tickets\.php/.test(this.page.url())) {
    throw friendly({
      message: `Expected the login to be refused with "${text}", but the page ("${await pageTitle(this)}") does not say so (${this.page.url()}).`,
      hint: 'Use it right after "I log in as … with the password …". A login that worked shows no refusal.',
    });
  }
});

/**
 * Assert that the site refused the last page or action with a message: an agent's "Access denied" for a department it
 * may not see, a client's "Unknown or invalid ticket ID.", a form's error.
 *
 * Example #1: Then I should be refused with "Access denied"
 * Example #2: Then I should be refused with "Unknown or invalid ticket ID."
 * Example #3: And I should be refused with "Access denied. Contact admin if you believe this is in error"
 * Example #4: Then we should be refused with "Access denied"
 * Example #5: Then should be refused with "Unknown or invalid ticket ID."
 *
 */
Then(/^(I |we )*should be refused with "([^"]*)"$/, async function (pronounCase, text) {
  const result = await waitForValue(() => messages(this.page), (m) => m.some((x) => x.toLowerCase().includes(text.toLowerCase())), budget(this));
  if (!result.ok) {
    throw friendly({
      message: `Expected the site to refuse with "${text}", but the page "${await pageTitle(this)}" does not say so${result.value && result.value.length ? ` (it says "${result.value.join(' ')}")` : ''}.`,
      hint: 'osTicket says a refusal in the message bar of the page it answers with.',
    });
  }
});
