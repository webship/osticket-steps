<p align="center"><img src="https://raw.githubusercontent.com/webship/osticket-steps/2.0.x/assets/logo.png" alt="osTicket logo" width="200"></p>

# osticket-steps

[![Test](https://github.com/webship/osticket-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/osticket-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/osticket-steps) · [GitHub](https://github.com/webship/osticket-steps) · [Issues](https://github.com/webship/osticket-steps/issues) · [Releases](https://github.com/webship/osticket-steps/releases) · [Docs](https://webship.co/docs/webship-js/2.0.x/osticket-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing osTicket, the open-source helpdesk ticket system, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers both sides of a helpdesk:

- **logging in and out**: an agent of the users registry on the staff panel, a client on the portal, each by its
  handle (osTicket logs in with the user name), the forms, a refused login, who the session is, logging out;
- **the client portal**: a guest opening a ticket with its address, a signed-in client opening one, a client's own
  tickets and their replies (never the agents' internal notes), a client's reply;
- **one ticket on the staff panel**: a reply, an internal note, its status (Open, Resolved, Closed), its assignee and
  its department, each through osTicket's own menus and dialogs; and what its page shows: its status, department,
  assignee and thread;
- **the lists**: the open, closed and assigned-to-me queues of the staff panel, a client's own tickets, the search;
- **what an account may not see or do**: a department an agent has no access to ("Access denied"), someone else's
  ticket for a client ("Unknown or invalid ticket ID."), a reply an agent may not write.

osTicket has no API that reads or deletes tickets (its API only creates them), so the steps make and remove their test
content the way a person does, in a browser session of its own as the managing agent: a guest's ticket on the portal,
moved to a department through the ticket's Transfer when a step names one, and deleted after the scenario with
osTicket's own "Delete Ticket". The Webship Workspace's `cmd-tools-osticket-cli.sh <site> --tidy`, or the build script's
`TIDY_ONLY=1`, removes what a stopped run left (its tickets, and the users its guest tickets made).

No step phrase names the platform: a scenario reads `When I post the internal note "…" on the ticket` and
`Then I should be refused the ticket "…"`.

CI builds a real osTicket site with [DDEV](https://ddev.com) on the runner (osTicket v1.18.5 at a pinned commit, put in
place by osTicket's own deploy and installed by its own installer, on Apache, PHP 8.4 and MariaDB 11.4, with the
accounts of the suite and the sample tickets), runs the whole suite against it twice on every push and pull request,
removes what each run left and checks the site then holds what it held before, then runs the assertions that must
fail; see [The test site](#the-test-site) and [`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Every scenario starts by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "developer" user` | Logs in as an account of the users registry, by its handle: an agent on the staff panel, a client on the portal. The first time in a run through the form, then its session is put back |
| `When I log in with the "developer" user` | Fills and submits the form of the account's kind with its user name and password, and asserts nothing: for scenarios about the login itself |
| `When I log in as "developer" with the password "wrong"` | The staff panel's form, with a user name and a password as typed |
| `When I log in to the portal as "requester" with the password "wrong"` | The portal's form, the same way |
| `Given I am not logged in` | The browser forgets its session |
| `When I log out` | Logs out through the site ("Log Out", "Sign Out"), and waits until the session is a visitor's |
| `Then I should be logged in as "Developer Test"` | The session is the account's: its name (the staff panel shows an agent's first name), or a handle |
| `Then I should not be logged in` | The session is a visitor's |
| `Then the login should be refused with "Access denied"` | The login was refused with that message |
| `Then I should be refused with "Access denied"` | The site refused the last page or action with that message |

```gherkin
Scenario: An agent logs in on the staff panel and out again
  Given I am not logged in
  When I log in with the "developer" user
  Then I should be logged in as "Developer Test"
  When I log out
  Then I should not be logged in
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), git, python3, and Node.js 24 or later with npm. osTicket and
its database run in DDEV's containers.

**1. The site.** The pack's own build script (the one CI runs) makes the site in a DDEV project: osTicket v1.18.5 at the
commit it pins (`c0cb19a46003`), osTicket's own deploy and installer, the four accounts of [Test users](#test-users),
the departments Support, Maintenance and Sales and the sample tickets (see [The test site](#the-test-site)).

```bash
git clone https://github.com/webship/osticket-steps.git
SITE_DIR="$PWD/osticket-site" osticket-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://osticketsteps.ddev.site` (the staff panel at `/scp/`). In the
[Webship Workspace](https://github.com/webship/workspace) (container-based, DDEV by default), its osTicket plugin builds
the same site in a sites folder, on DDEV, Docker Compose, Podman or Kubernetes, and wires this pack into the testing
setup of the site:

```bash
bash core/scripts/plugins.sh --require osticket --with-needs
bash core/scripts/plugins.sh --activate osticket --with-needs
bash core/scripts/plugins.sh --install osticket
bash dev/cmd-osticket-project.sh helpdesk --install --add-users --sample-content
bash dev/cmd-tools-testing.sh helpdesk --run
```

**2. A test project.**

```bash
mkdir helpdesk-tests && cd helpdesk-tests
npm init -y
npm install --save-dev webship-js @webship-js/osticket-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/osticket-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://osticketsteps.ddev.site',
  // The agent that makes and removes test content in a browser session of its own: one that works every department
  // and may delete tickets.
  manager: process.env.MANAGER || 'owner',
  // The department a step works in when it names none.
  department: process.env.DEPARTMENT || 'Support',
  users: {
    owner: { username: 'owner', password: process.env.OSTICKET_OWNER_PASSWORD, name: 'Owner Test', kind: 'agent' },
    developer: { username: 'developer', password: process.env.OSTICKET_DEVELOPER_PASSWORD, name: 'Developer Test', kind: 'agent' },
    viewer: { username: 'viewer', password: process.env.OSTICKET_VIEWER_PASSWORD, name: 'Viewer Test', kind: 'agent' },
    requester: { username: 'requester', password: process.env.OSTICKET_REQUESTER_PASSWORD, name: 'Requester Test', kind: 'client' },
  },
  // … webship-js's own parameters (minWaitTime, screenshot, javascript …)
},
```

`kind` says where an account logs in: `agent` on the staff panel, `client` on the portal. This repository's own
[`cucumber.js`](cucumber.js) is a whole example.

**4. Run.**

```bash
npx cucumber-js                                      # every feature
npx cucumber-js tests/features/tickets.feature       # one feature
CUCUMBER_TAGS=@permissions npx cucumber-js           # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/osticket-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-osticket`](https://webship.co/docs/webship-workspace/1.0.x/plugins/osticket) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-osticket#install).

## Steps

### Test content

| Step | What it does |
| --- | --- |
| `Given there is a ticket "Webship test reply"` | Opens a ticket as a guest of the portal (General Inquiry, so the default department); `from the "requester" user` makes it a client's; `in the department "Maintenance"` has the managing agent transfer it there. A ticket of the subject left by a stopped run goes first; it goes after the scenario |
| `Given there is no ticket "Webship test new"` | Deletes any ticket of that subject, as the managing agent |

### The client portal

| Step | What it does |
| --- | --- |
| `When I open a new ticket "Webship test opened"` | The portal's "Open a New Ticket": a signed-in client's (it lands on the ticket); `as "Name" from "address"` a guest's; `in the help topic "…"`, `with the message "…"`. It goes after the scenario |
| `Then the ticket should be opened` | "Support ticket request created", or the client's new ticket on screen |

### One ticket

| Step | What it does |
| --- | --- |
| `When I open the ticket "Exported reports have no date"` | Opens a ticket by its subject: on the staff panel for an agent, on the portal for a client |
| `When I reply "…" to the ticket` | An agent's "Post Reply" (mailed to the client), or a client's "Post a Reply" |
| `When I post the internal note "…" on the ticket` | An agent's internal note: the client never sees it |
| `When I set the status of the ticket to "Resolved"` | osTicket's status menu and its dialog: Open, Resolved, Closed |
| `When I assign the ticket to "Developer Test"` | The Assign menu's "Agent" and its dialog |
| `When I transfer the ticket to the department "Maintenance"` | The ticket's Department and its Transfer dialog |
| `Then the status of the ticket should be "Open"` | Its status |
| `Then the department of the ticket should be "Support"` | Its department |
| `Then the ticket should be assigned to "Developer Test"` | Its assignee (`should not be assigned` for nobody) |
| `Then the ticket should show the reply "…" by "Developer Test"` | An entry of its thread: `the reply`, `the internal note` or `the message` (the client's), by its author |
| `Then the ticket should not show "…"` | The ticket's page does not show the text (what a client may not read) |

### The lists

| Step | What it does |
| --- | --- |
| `When I open the open tickets` | The staff panel's "Open" queue (the departments the agent works in), or a client's open tickets |
| `When I open the closed tickets` | The "Closed" queue, or a client's closed tickets |
| `When I open the tickets assigned to me` | The staff panel's "Assigned to Me" |
| `When I search for "export"` | The staff panel's search box |
| `Then the ticket list should show "…"` | A ticket of the list on screen, by its subject (`should not show` for the opposite) |
| `Then the ticket list should be empty` | No ticket |

### What an account may not see or do

| Step | What it does |
| --- | --- |
| `Then I should not be able to reply to the ticket` | The staff panel offers the agent no "Post Reply" |
| `Then I should be refused the ticket "…"` | The site refuses the ticket: "Access denied" to an agent without access to its department, "Unknown or invalid ticket ID." to a client it is not the ticket of |
| `Then I should be refused with "Access denied"` | The site refused the last page or action |

```gherkin
Scenario: A department an agent has no access to
  Given I am a logged in user with the "viewer" user
  Then I should be refused the ticket "The upload error page has no way back"
```

## Rules of a suite

- Log in by a handle of the users registry; never write a password into a feature.
- Never create or delete an account in a suite: accounts are configuration, made by the build of the site.
- Change only what the scenario made: a reply, a note, a status, an assignee and a department go on a ticket of
  `Given there is a ticket "…"` or one the scenario opened, which goes after it. The sample tickets are read only.
- Name test content "Webship test …": the Workspace's `cmd-tools-osticket-cli.sh <site> --tidy` (or the build script's
  `TIDY_ONLY=1`) removes it, and the users a test's guest tickets made (`webship.…@example.com`).
- osTicket locks an account after several failed logins for a while: refuse the login of an account the next scenarios
  do not log in as (the session feature uses `nobody`).

## What osTicket does that a suite meets

- **The View only role allows internal notes.** osTicket's own role "View only" has no Post Reply, no status and no
  assign, but it still has Post Internal Note. The pack asserts what osTicket does: the viewer may not reply.
- **The search finds what osTicket's cron indexed.** The search box searches subjects osTicket's cron has indexed; a
  ticket made a moment ago may not be found until the cron has run (the build runs it once after the sample tickets,
  and the Workspace's site turns osTicket's auto cron on). Search the sample tickets, or a list, not a ticket the
  scenario has just made.
- **The staff panel loads its pages without a page load,** and a ticket page scrolls itself to its thread: the steps
  wait for the page's own content and open osTicket's menus and dialogs as its own script does.
- **A reply by an agent assigns the ticket to that agent** when nobody has it, as osTicket does.

## Users and roles

The accounts this suite signs in as, each with a real role of osTicket (the build makes them with its own tools).

| User | Role in osTicket | What they can do |
| --- | --- | --- |
| `owner` | agent, administrator | Helpdesk admin, all departments |
| `developer` | agent, Expanded Access | Works tickets of its departments |
| `viewer` | agent, View only | Reads tickets |
| `requester` | user (client portal) | Opens and follows own tickets |

Roles as osTicket documents them: https://docs.osticket.com/en/latest/Admin/Agents/Roles.html

## Test users

The accounts the features log in as, each with the password `dD.123123ddd`:

| Handle | User name | Name | Kind | What it may do |
| --- | --- | --- | --- | --- |
| `owner` | `owner` | Owner Test | agent | Administers the helpdesk, works every department, deletes tickets: the managing agent |
| `developer` | `developer` | Developer Test | agent | Works Support and Maintenance (Expanded Access), not Sales |
| `viewer` | `viewer` | Viewer Test | agent | Sees Support with osTicket's View only role |
| `requester` | `requester` | Requester Test | client | A client of the portal: opens tickets, sees and answers its own |

## The test site

`.github/scripts/build-ddev-site.sh` builds it; `COUNTS_ONLY=1` makes it print what the site holds (tickets, open
tickets, messages, replies, notes, attachments, agents, clients, departments), which CI compares before and after each
run, and `TIDY_ONLY=1` removes what a run left. The departments: Support (the default), Maintenance and Sales. The
sample tickets:

- "The login page does not keep the user name": the requester's, Support, open, assigned to the developer, with the
  developer's reply and the owner's internal note;
- "Exported reports have no date": the requester's, Support, open, unassigned;
- "Attachments larger than 2 MB fail": the requester's, Support, resolved;
- "The upload error page has no way back": Owner Test's, Maintenance, open, assigned to the developer;
- "A theme of another colour": the requester's, Support, closed;
- "The release checklist of the site": a sales contact's, Sales, open, assigned to the owner.

osTicket's installer adds its own welcome ticket, "osTicket Installed!". The features read the sample tickets and never
change them.

## The assertions that must fail

`tests/must-fail/` holds scenarios that assert something that is not true on the test site; `npm run test:must-fail`
runs them and checks that each fails at its last step with the message its description announces, and a hint. A step
that cannot fail proves nothing.

## Logo

The logo is osTicket's own, as its staff panel shows it (`scp/images/ost-logo.png` of osTicket's source, GPL-2.0). It
names the platform the pack tests.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT (see `LICENSE`).
