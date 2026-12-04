<?php
// Install osTicket with its own installer (setup/inc/class.installer.php), from an answers file only its owner reads,
// which this script removes once read. Nothing it prints carries a password.
//   php install.php <osTicket root> <answers.json>
if (PHP_SAPI !== 'cli') { exit(1); }
$root = rtrim($argv[1] ?? '', '/');
$answersFile = $argv[2] ?? '';
if (!is_file("$root/setup/setup.inc.php") || !is_file($answersFile)) { fwrite(STDERR, "usage: install.php <root> <answers.json>\n"); exit(2); }
if ((fileperms($answersFile) & 0077) !== 0) { @unlink($answersFile); fwrite(STDERR, "the answers file must be readable by its owner only\n"); exit(2); }
$vars = json_decode((string) file_get_contents($answersFile), true);
@unlink($answersFile);
if (!is_array($vars)) { fwrite(STDERR, "the answers are not JSON\n"); exit(2); }
$vars['passwd2'] = $vars['passwd'] ?? '';

chdir("$root/setup");
$_SERVER['HTTP_HOST'] = parse_url($vars['helpdesk_url'] ?? '', PHP_URL_HOST) ?: 'localhost';
$_SERVER['REQUEST_URI'] = '/setup/install.php';
$_SERVER['SCRIPT_NAME'] = '/setup/install.php';
require 'setup.inc.php';
require_once INC_DIR . 'class.installer.php';

$installer = new Installer("$root/include/ost-config.php");
if (!$installer->config_exists() || !$installer->config_writable()) { fwrite(STDERR, "include/ost-config.php is missing or not writable\n"); exit(3); }
if (preg_match("/define\('OSTINSTALLED',TRUE\)/i", (string) file_get_contents($installer->getConfigFile()))) { echo "osTicket is installed already: nothing done.\n"; exit(0); }
$ok = $installer->install($vars);
$errors = array_filter((array) $installer->errors);
if (!$ok || $errors) {
  foreach ($errors as $field => $error) { printf("%s: %s\n", $field, strip_tags((string) $error)); }
  exit(4);
}
printf("osTicket %s is installed.\n", $installer->getVersionVerbose());
