<?php
/*
 * osTicket's site, as the Webship Workspace's osTicket plugin keeps it: its accounts, its sample tickets, its counts,
 * the clean-up after a test run, and the work of the dashboard's tracker as the person's own staff account. Every verb
 * uses osTicket's own classes (Staff, User, UserAccount, Ticket, ThreadEntry) and reads its input as JSON on stdin, so no
 * password ever reaches a command line; nothing it prints carries one.
 *
 *   php osticket-site.php <verb> <osTicket root> < input.json
 *
 * Verbs: configure, accounts, cancel, sample, counts, list, tidy (the site's); who, departments, agents, tickets, ticket, reply,
 * note, status, assign, create (the tracker's: the input names the staff account and its password, checked first).
 *
 * Written by the osTicket builder of the Webship Workspace; build again rather than editing by hand.
 */
if (PHP_SAPI !== 'cli') { exit(1); }
$verb = $argv[1] ?? '';
$root = rtrim($argv[2] ?? '', '/');
if (!is_file("$root/bootstrap.php")) { fwrite(STDERR, "usage: osticket-site.php <verb> <osTicket root> < input.json\n"); exit(2); }
$raw = stream_get_contents(STDIN);
$in = strlen(trim((string) $raw)) ? json_decode($raw, true) : array();
if (!is_array($in)) { site_fail('its input is not JSON'); }

chdir($root);
$_SERVER['SCRIPT_NAME'] = 'osticket-site.php';
require_once "$root/bootstrap.php";
require_once CLI_DIR . 'cli.inc.php';
Bootstrap::loadConfig();
Bootstrap::defineTables(TABLE_PREFIX);
Bootstrap::loadCode();
Bootstrap::connect();
if (!($ost = osTicket::start()) || !($cfg = $ost->getConfig())) { site_fail('osTicket could not start: is it installed?'); }
$GLOBALS['ost'] = $ost; $GLOBALS['cfg'] = $cfg;

const SITE_TEST_PREFIX = 'Webship test';

function site_fail($message) { fwrite(STDERR, "osticket-site.php: $message\n"); exit(1); }
function say($line) { echo $line, "\n"; }
function out($data) { echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), "\n"; }

function dept_named($name) {
  $dept = Dept::lookup(array('name' => $name));
  if (!$dept) site_fail("no department '$name'");
  return $dept;
}
function role_named($name) {
  $role = Role::lookup(array('name' => $name));
  if (!$role) site_fail("no role '$name'");
  return $role;
}
function status_named($name) {
  $status = TicketStatus::lookup(array('name' => $name));
  if (!$status) site_fail("no ticket status '$name'");
  return $status;
}

/*
 * What each role of the default accounts is, in the departments: the owner administers and works every department;
 * the developer works Support and Maintenance (not Sales); the viewer sees Support and changes nothing; the requester
 * is a client of the portal.
 */
function role_plan($role, $in) {
  $support = $in['department'] ?? 'Support';
  $other = $in['other_department'] ?? 'Maintenance';
  $private = $in['private_department'] ?? 'Sales';
  switch ($role) {
    case 'owner': return array('admin' => 1, 'primary' => array($support, 'All Access'), 'extra' => array(array($other, 'All Access'), array($private, 'All Access')));
    case 'developer': return array('admin' => 0, 'primary' => array($support, 'Expanded Access'), 'extra' => array(array($other, 'Expanded Access')));
    case 'viewer': return array('admin' => 0, 'primary' => array($support, 'View only'), 'extra' => array());
    case 'workspace': return array('admin' => 1, 'primary' => array($support, 'All Access'), 'extra' => array(array($other, 'All Access'), array($private, 'All Access')));
  }
  return null;
}

function save_agent($a, $in) {
  $plan = role_plan($a['role'], $in);
  $staff = Staff::lookup(array('username' => $a['login']));
  $made = false;
  if (!$staff) {
    $staff = Staff::create(array('username' => $a['login'], 'isactive' => 1, 'max_page_size' => 25));
    $made = true;
  }
  $primary = dept_named($plan['primary'][0]);
  $staff->set('firstname', $a['first']);
  $staff->set('lastname', $a['last']);
  $staff->set('email', $a['email']);
  $staff->set('isactive', 1);
  $staff->set('isadmin', $plan['admin']);
  $staff->set('dept_id', $primary->getId());
  $staff->set('role_id', role_named($plan['primary'][1])->getId());
  if ($plan['admin']) {
    $staff->updatePerms(array(User::PERM_CREATE, User::PERM_EDIT, User::PERM_DELETE, User::PERM_MANAGE, User::PERM_DIRECTORY,
      Organization::PERM_CREATE, Organization::PERM_EDIT, Organization::PERM_DELETE, FAQ::PERM_MANAGE, Email::PERM_BANLIST,
      Dept::PERM_DEPT, Staff::PERM_STAFF));
  } else {
    $staff->updatePerms(array(User::PERM_DIRECTORY));
  }
  if (!$staff->save()) site_fail("the agent {$a['login']} could not be saved");
  // Its departments beyond the primary one, and none other.
  foreach ($staff->dept_access as $da) { $da->delete(); }
  $staff->dept_access->reset();
  foreach ($plan['extra'] as $extra) {
    $staff->dept_access->add(new StaffDeptAccess(array('dept_id' => dept_named($extra[0])->getId(), 'role_id' => role_named($extra[1])->getId())));
  }
  $staff->dept_access->saveAll();
  $password = $a['password'] ?? '';
  $changed = false;
  if (strlen($password) && !$staff->cmp_passwd($password)) {
    $staff->setPassword($password);
    $staff->change_passwd = 0;
    $staff->save();
    $changed = true;
  }
  return array($staff, $made, $changed);
}

function save_client($a) {
  $user = User::lookupByEmail($a['email']);
  $made = false;
  if (!$user) {
    $user = User::fromVars(array('email' => $a['email'], 'name' => trim($a['first'] . ' ' . $a['last'])));
    if (!$user) site_fail("the client {$a['email']} could not be made");
    $made = true;
  }
  $account = $user->getAccount();
  $changed = false;
  if (!$account) {
    $errors = array();
    $account = UserAccount::register($user, array('username' => $a['login'], 'passwd1' => $a['password'], 'passwd2' => $a['password'],
      'timezone' => 'UTC', 'backend' => ''), $errors);
    if (!$account) site_fail("the portal account of {$a['email']} could not be made: " . implode('; ', $errors));
    $changed = true;
  } else {
    if ($a['login'] && strcasecmp((string) $account->get('username'), $a['login'])) { $account->set('username', $a['login']); }
    if (strlen($a['password'] ?? '') && !Passwd::cmp($a['password'], $account->get('passwd'))) {
      $account->set('passwd', Passwd::hash($a['password']));
      $changed = true;
    }
    if (!$account->isConfirmed()) { $account->confirm(); }
    if ($account->isLocked()) { $account->unlock(); }
    $account->save(true);
  }
  return array($user, $made, $changed);
}

/* accounts: {"accounts": [{"login", "email", "password", "first", "last", "role": owner|developer|viewer|requester|workspace}]} */
function accounts($in) {
  foreach (($in['accounts'] ?? array()) as $a) {
    foreach (array('login', 'email', 'first', 'last', 'role') as $k) { if (!isset($a[$k]) || $a[$k] === '') site_fail("an account without its $k"); }
    if ($a['role'] === 'requester') {
      list($user, $made, $changed) = save_client($a);
      say(sprintf('Client %s (%s): %s%s.', $a['login'], $a['email'], $made ? 'made' : 'there', $changed ? ', its password set' : ''));
    } elseif (role_plan($a['role'], $in)) {
      list($staff, $made, $changed) = save_agent($a, $in);
      say(sprintf('Agent %s (%s, %s): %s%s.', $a['login'], $a['role'], $staff->getDept()->getName(), $made ? 'made' : 'there', $changed ? ', its password set' : ''));
    } else {
      site_fail("no role '{$a['role']}'");
    }
  }
}

/* cancel: {"logins": [...]}: agents made inactive, clients' portal accounts locked; nothing removed. */
function cancel($in) {
  foreach (($in['logins'] ?? array()) as $login) {
    if ($staff = Staff::lookup(array('username' => $login))) {
      $staff->set('isactive', 0); $staff->save();
      say("Agent $login: inactive.");
    } elseif ($account = UserAccount::lookup(array('username' => $login))) {
      $account->lock(); $account->save(true);
      say("Client $login: locked.");
    } else {
      say("$login: not there.");
    }
  }
}

function as_staff($staff) { $GLOBALS['thisstaff'] = $staff; }

function make_ticket($t, $in) {
  $errors = array();
  $vars = array(
    'email' => $t['email'], 'name' => $t['name'], 'subject' => $t['subject'], 'message' => $t['message'],
    'topicId' => $t['topic'] ?? 1, 'source' => 'Other', 'deptId' => dept_named($t['department'] ?? 'Support')->getId(),
    'autorespond' => false, 'alert' => false,
  );
  // osTicket's API origin, its source Other: what a ticket made for the site, not by a person, is; with no agent behind
  // it (the agent of an earlier reply would have its permissions checked). The tracker's create checks its agent's first.
  $agent = $GLOBALS['thisstaff'] ?? null;
  $GLOBALS['thisstaff'] = null;
  $ticket = Ticket::create($vars, $errors, 'api', false, false);
  $GLOBALS['thisstaff'] = $agent;
  if (!$ticket || $errors) site_fail("the ticket '{$t['subject']}' could not be made: " . json_encode($errors));
  return $ticket;
}

function post_reply($ticket, $staff, $text, $status = null) {
  as_staff($staff);
  $errors = array();
  $vars = array('response' => $text, 'reply-to' => 'none', 'poster' => $staff, 'staffId' => $staff->getId());
  if ($status) $vars['reply_status_id'] = status_named($status)->getId();
  if (!$ticket->postReply($vars, $errors, false, false)) site_fail("a reply on #{$ticket->getNumber()} failed: " . json_encode($errors));
}
function post_note($ticket, $staff, $text, $title = '') {
  as_staff($staff);
  $errors = array();
  if (!$ticket->postNote(array('note' => $text, 'title' => $title), $errors, $staff, false)) site_fail("a note on #{$ticket->getNumber()} failed: " . json_encode($errors));
}
function set_status($ticket, $staff, $name) {
  as_staff($staff);
  $errors = array();
  if (!$ticket->setStatus(status_named($name), '', $errors)) site_fail("#{$ticket->getNumber()} could not become $name: " . json_encode($errors));
}
function assign_to($ticket, $staff, $by) {
  as_staff($by);
  if (!$ticket->assignToStaff($staff, '', false)) site_fail("#{$ticket->getNumber()} could not be assigned to " . $staff->getUserName());
}

/*
 * sample: {"tickets": [{"subject", "email", "name", "message", "department", "topic", "assignee", "replies": [{"by",
 * "text"}], "notes": [{"by", "text"}], "status"}]}: once; a ticket of the same subject already there is left alone.
 */
function sample($in) {
  foreach (($in['tickets'] ?? array()) as $t) {
    if (Ticket::objects()->filter(array('cdata__subject' => $t['subject']))->count()) { say("Ticket '{$t['subject']}': there."); continue; }
    $ticket = make_ticket($t, $in);
    $owner = Staff::lookup(array('username' => $t['by_agent'] ?? 'owner'));
    if (!empty($t['assignee'])) {
      $agent = Staff::lookup(array('username' => $t['assignee']));
      if (!$agent) site_fail("no agent {$t['assignee']}");
      assign_to($ticket, $agent, $owner ?: $agent);
    }
    foreach (($t['replies'] ?? array()) as $r) { post_reply($ticket, Staff::lookup(array('username' => $r['by'])), $r['text']); }
    foreach (($t['notes'] ?? array()) as $n) { post_note($ticket, Staff::lookup(array('username' => $n['by'])), $n['text']); }
    // Closing makes the closing agent the assignee: the ticket's own assignee closes it, else the owner.
    if (!empty($t['status']) && strcasecmp($t['status'], 'Open')) { set_status($ticket, !empty($agent) ? $agent : $owner, $t['status']); }
    $agent = null;
    $ticket = Ticket::lookup($ticket->getId());
    say(sprintf('Ticket %s (%s, %s): %s', $ticket->getNumber(), $ticket->getStatus()->getName(), $ticket->getDeptName(), $ticket->getSubject()));
  }
}

/*
 * configure: the helpdesk's settings the builder sets after osTicket's installer: its own cron run from the staff
 * panel's activity (auto cron), which also brings the search index up to date with new tickets.
 */
function configure($in) {
  global $cfg;
  $cfg->update('enable_auto_cron', 1);
  say('Auto cron: on.');
}

function counts($in) {
  $entries = function ($type) { return ThreadEntry::objects()->filter(array('thread__object_type' => 'T', 'type' => $type))->count(); };
  out(array(
    'tickets' => Ticket::objects()->count(),
    'open' => Ticket::objects()->filter(array('status__state' => 'open'))->count(),
    'messages' => $entries('M'),
    'replies' => $entries('R'),
    'notes' => $entries('N'),
    'attachments' => Attachment::objects()->filter(array('type' => 'H'))->count(),
    'agents' => Staff::objects()->count(),
    'clients' => User::objects()->count(),
    'departments' => Dept::objects()->count(),
  ));
}

function site_list($in) {
  foreach (Ticket::objects()->order_by('ticket_id') as $t) {
    $assignee = $t->getStaff();
    say(sprintf('Ticket %s (%s, %s%s): %s', $t->getNumber(), $t->getStatus()->getName(), $t->getDeptName(),
      $assignee ? ', ' . $assignee->getUserName() : '', $t->getSubject()));
  }
}

/* tidy: the tickets a test run left ("Webship test …"), deleted with osTicket's own removal. */
function tidy($in) {
  $gone = 0;
  foreach (Ticket::objects()->filter(array('cdata__subject__startswith' => SITE_TEST_PREFIX)) as $t) {
    $number = $t->getNumber(); $subject = $t->getSubject();
    if (!$t->delete()) site_fail("ticket $number could not be removed");
    say("Removed ticket $number: $subject");
    $gone++;
  }
  // The users a test run's guest tickets made (webship.…@example.com), once no ticket of theirs is left.
  foreach (User::objects()->filter(array('emails__address__startswith' => 'webship.')) as $u) {
    $email = (string) $u->getEmail();
    if (!preg_match('/^webship\.[a-z0-9.-]+@example\.com$/', $email)) continue;
    if (Ticket::objects()->filter(array('user_id' => $u->getId()))->count()) continue;
    $errors = array();
    if (!$u->delete()) site_fail("the user $email could not be removed");
    say("Removed user $email");
    $gone++;
  }
  if (!$gone) say('Nothing a test run left.');
}

// ---------------------------------------------------------------------------------------------------------------------
// The tracker's work, as the person's own staff account: its username and password come in the input and osTicket
// checks them first (an active agent, its password). What an agent may not see or do, osTicket refuses as for its
// pages. Each verb prints one line of JSON.
// ---------------------------------------------------------------------------------------------------------------------

// A refusal is an answer, not a failure: one line of JSON, ok false, and the script ends well.
function refuse($message) { out(array('ok' => false, 'error' => $message)); exit(0); }

function agent_of($in) {
  $login = (string) ($in['username'] ?? '');
  $password = (string) ($in['password'] ?? '');
  $staff = strlen($login) ? Staff::lookup(array('username' => $login)) : null;
  if (!$staff || !$staff->isActive() || !strlen($password) || !$staff->check_passwd($password, false)) {
    refuse('osTicket does not know this agent with this password, or the agent is not active');
  }
  as_staff($staff);
  return $staff;
}

function person_of_staff($staff) {
  if (!$staff) return null;
  return array('name' => (string) $staff->getName(), 'username' => (string) $staff->getUserName(), 'kind' => 'agent',
    'standing' => $staff->isAdmin() ? 'owner' : 'member');
}
function person_of_user($user) {
  if (!$user) return null;
  return array('name' => (string) $user->getName(), 'email' => (string) $user->getEmail(), 'kind' => 'client', 'standing' => 'outside');
}

function ticket_row($t) {
  $assignee = $t->getStaff();
  return array(
    'number' => (string) $t->getNumber(), 'id' => (int) $t->getId(), 'subject' => (string) $t->getSubject(),
    'status' => (string) $t->getStatus()->getName(), 'state' => (string) $t->getStatus()->getState(),
    'department' => (string) $t->getDeptName(), 'assignee' => person_of_staff($assignee),
    'topic' => $t->getTopic() ? (string) $t->getTopic()->getName() : '',
    'user' => person_of_user($t->getOwner()),
    'created' => gmdate('c', strtotime($t->getCreateDate())), 'updated' => gmdate('c', strtotime($t->getUpdateDate() ?: $t->getCreateDate())),
  );
}

function ticket_for($staff, $in, $perm = null) {
  $number = preg_replace('/^#/', '', (string) ($in['number'] ?? ''));
  if (!preg_match('/^[0-9A-Za-z-]{1,20}$/', $number)) refuse("not a ticket number: $number");
  $t = Ticket::lookupByNumber($number);
  if (!$t || !$t->checkStaffPerm($staff)) refuse("#$number is not a ticket this agent can open");
  if ($perm && !$t->checkStaffPerm($staff, $perm)) refuse("osTicket does not let this agent do that on #$number ($perm)");
  return $t;
}

function work_who($in) {
  $staff = agent_of($in);
  out(array('ok' => true, 'agent' => person_of_staff($staff), 'departments' => array_values(array_map(function ($id) {
    $d = Dept::lookup($id); return $d ? (string) $d->getName() : ''; }, $staff->getDepts()))));
}

function work_departments($in) {
  $staff = agent_of($in);
  $names = array();
  foreach ($staff->getDepts() as $id) { if ($d = Dept::lookup($id)) $names[] = (string) $d->getName(); }
  sort($names);
  out(array('ok' => true, 'departments' => $names));
}

function work_agents($in) {
  agent_of($in);
  $dept = Dept::lookup(array('name' => (string) ($in['department'] ?? '')));
  $people = array();
  foreach (Staff::objects()->filter(array('isactive' => 1)) as $s) {
    if ($dept && !$s->canAccessDept($dept)) continue;
    $people[] = person_of_staff($s);
  }
  out(array('ok' => true, 'agents' => $people));
}

function work_tickets($in) {
  $staff = agent_of($in);
  $q = Ticket::objects()->filter($staff->getTicketsVisibility())->filter(array('status__state' => 'open'));
  if (!empty($in['department'])) $q = $q->filter(array('dept__name' => (string) $in['department']));
  $view = (string) ($in['view'] ?? 'open');
  if ($view === 'mine') {
    $q = $q->filter(array('staff_id' => $staff->getId()));
  } elseif ($view === 'assigned') {
    $who = trim((string) ($in['who'] ?? ''));
    $agent = strcasecmp($who, 'me') ? Staff::lookup(array('username' => $who)) : $staff;
    if (!$agent) refuse("$who is not an agent of the helpdesk");
    $q = $q->filter(array('staff_id' => $agent->getId()));
  } elseif ($view === 'query') {
    $words = trim((string) ($in['text'] ?? ''));
    if (strlen($words)) $q = $q->filter(Q::any(array('cdata__subject__contains' => $words, 'number' => ltrim($words, '#'))));
  }
  $limit = max(1, min(100, (int) ($in['limit'] ?? 50)));
  $rows = array();
  foreach ($q->order_by('-lastupdate')->limit($limit) as $t) { $rows[] = ticket_row($t); }
  out(array('ok' => true, 'tickets' => $rows));
}

function work_ticket($in) {
  $staff = agent_of($in);
  $t = ticket_for($staff, $in);
  $row = ticket_row($t);
  $entries = array();
  foreach ($t->getThread()->getEntries()->order_by('created') as $e) {
    $type = (string) $e->getType();
    $poster = $e->getStaffId() ? person_of_staff(Staff::lookup($e->getStaffId())) : person_of_user($e->getUser());
    $entries[] = array('type' => $type === 'M' ? 'message' : ($type === 'R' ? 'reply' : ($type === 'N' ? 'note' : $type)),
      'title' => (string) $e->getTitle(), 'author' => $poster ?: array('name' => (string) $e->getPoster(), 'standing' => 'unknown'),
      'body' => trim(html_entity_decode(strip_tags(str_ireplace(array('<br>', '<br/>', '<br />', '</p>'), "\n", (string) $e->getBody()->getClean())), ENT_QUOTES)),
      'created' => gmdate('c', strtotime($e->getCreateDate())));
  }
  $row['entries'] = $entries;
  out(array('ok' => true, 'ticket' => $row));
}

function work_reply($in) {
  $staff = agent_of($in);
  $t = ticket_for($staff, $in, Ticket::PERM_REPLY);
  post_reply($t, $staff, (string) ($in['text'] ?? ''));
  out(array('ok' => true, 'number' => (string) $t->getNumber()));
}

function work_note($in) {
  $staff = agent_of($in);
  $t = ticket_for($staff, $in);
  $text = (string) ($in['text'] ?? '');
  if (!strlen(trim($text))) refuse('an internal note needs its text');
  post_note($t, $staff, $text, (string) ($in['title'] ?? ''));
  out(array('ok' => true, 'number' => (string) $t->getNumber()));
}

function work_status($in) {
  $staff = agent_of($in);
  $name = (string) ($in['status'] ?? '');
  $status = TicketStatus::lookup(array('name' => $name));
  if (!$status || !in_array($status->getState(), array('open', 'closed'))) refuse("not a status a ticket can be set to: $name");
  $t = ticket_for($staff, $in, $status->getState() === 'closed' ? Ticket::PERM_CLOSE : null);
  $errors = array();
  if (!$t->setStatus($status, '', $errors)) refuse('osTicket did not change the status: ' . implode('; ', array_map('strip_tags', $errors)));
  out(array('ok' => true, 'number' => (string) $t->getNumber(), 'status' => (string) $status->getName()));
}

function work_assign($in) {
  $staff = agent_of($in);
  $t = ticket_for($staff, $in, Ticket::PERM_ASSIGN);
  $who = trim((string) ($in['to'] ?? ''));
  $agent = strcasecmp($who, 'me') ? Staff::lookup(array('username' => $who)) : $staff;
  if (!$agent || !$agent->isActive()) refuse("$who is not an active agent of the helpdesk");
  if (!$agent->canAccessDept($t->getDept())) refuse("$who has no access to the department " . $t->getDeptName());
  if (!$t->assignToStaff($agent, '', false)) refuse('osTicket did not assign the ticket');
  out(array('ok' => true, 'number' => (string) $t->getNumber(), 'assignee' => person_of_staff($agent)));
}

function work_create($in) {
  $staff = agent_of($in);
  $dept = Dept::lookup(array('name' => (string) ($in['department'] ?? '')));
  if (!$dept || !$staff->canAccessDept($dept)) refuse('no department of that name this agent works in');
  $role = $staff->getRole($dept);
  if (!$role || !$role->hasPerm(Ticket::PERM_CREATE)) refuse('osTicket does not let this agent open tickets in ' . $dept->getName());
  $subject = trim((string) ($in['subject'] ?? ''));
  if (!strlen($subject)) refuse('a ticket needs its subject');
  // The ticket is the agent's own (its address as the ticket's user), in the department, as osTicket's API makes one. A
  // user of that address is made only by an agent osTicket lets make users, as on its own New Ticket.
  if (!User::lookupByEmail($staff->getEmail()) && !$staff->hasPerm(User::PERM_CREATE)) {
    refuse('osTicket does not let this agent make the user a new ticket is for (Users: Create): open it on the staff panel, or ask an administrator');
  }
  $t = make_ticket(array('email' => $staff->getEmail(), 'name' => $staff->getName(), 'subject' => $subject,
    'message' => (string) ($in['body'] ?? $subject), 'department' => $dept->getName(), 'topic' => 1), array());
  out(array('ok' => true, 'number' => (string) $t->getNumber()));
}

$verbs = array('configure' => 'configure', 'accounts' => 'accounts', 'cancel' => 'cancel', 'sample' => 'sample', 'counts' => 'counts', 'list' => 'site_list',
  'tidy' => 'tidy', 'who' => 'work_who', 'departments' => 'work_departments', 'agents' => 'work_agents',
  'tickets' => 'work_tickets', 'ticket' => 'work_ticket', 'reply' => 'work_reply', 'note' => 'work_note',
  'status' => 'work_status', 'assign' => 'work_assign', 'create' => 'work_create');
if (!isset($verbs[$verb])) site_fail("no verb '$verb' (" . implode(', ', array_keys($verbs)) . ')');
call_user_func($verbs[$verb], $in);
