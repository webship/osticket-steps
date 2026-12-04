@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site: its last step must fail with the message its
  description announces, and a hint. The scenarios only read; tests/check-must-fail.js runs them.

  Scenario: A session that is not the account named
    Fails with: Expected the session to be "Owner Test", but it is the agent "Developer".
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Owner Test"

  Scenario: A session when nobody is logged in
    Fails with: Expected the session to be "Developer Test", but nobody is logged in.
    Given I am not logged in
    Then I should be logged in as "Developer Test"

  Scenario: A logged in session is not a visitor's
    Fails with: Expected nobody to be logged in, but the session is "Developer"'s.
    Given I am a logged in user with the "developer" user
    Then I should not be logged in

  Scenario: A login that worked is not refused
    Fails with: Expected the login to be refused with "Access denied", but the page (
    Given I am not logged in
    When I log in with the "developer" user
    Then the login should be refused with "Access denied"

  Scenario: A page that refuses nothing
    Fails with: Expected the site to refuse with "Access denied", but the page
    Given I am a logged in user with the "developer" user
    When I go to "/scp/index.php"
    Then I should be refused with "Access denied"

  Scenario: A status the ticket is not in
    Fails with: Expected the ticket to be "Resolved", but it is "Open".
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the status of the ticket should be "Resolved"

  Scenario: A department the ticket is not in
    Fails with: Expected the ticket to be in the department "Sales", but it is in "Support".
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the department of the ticket should be "Sales"

  Scenario: An assignee the ticket does not have
    Fails with: Expected the ticket to be assigned to Owner Test, but it is "Developer Test".
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the ticket should be assigned to "Owner Test"

  Scenario: A ticket that is assigned
    Fails with: Expected nobody to be assigned the ticket, but it is Developer Test.
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the ticket should not be assigned

  Scenario: A reply the ticket does not have
    Fails with: Expected the ticket's thread to show the reply "Webship test nothing" by Developer Test
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the ticket should show the reply "Webship test nothing" by "Developer Test"

  Scenario: A text the ticket shows
    Fails with: Expected the ticket's page not to show "Reproduced on the test site.", but it does.
    Given I am a logged in user with the "requester" user
    When I open the ticket "The login page does not keep the user name"
    Then the ticket should not show "Reproduced on the test site."

  Scenario: A developer may reply
    Fails with: Expected no "Post Reply" on the ticket, but it is there.
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then I should not be able to reply to the ticket

  Scenario: A developer is not refused a ticket of Maintenance
    Fails with: Expected the ticket #
    Given I am a logged in user with the "developer" user
    Then I should be refused the ticket "The upload error page has no way back"

  Scenario: A ticket the list does not show
    Fails with: Expected the ticket list to show "Webship test nothing", but it shows
    Given I am a logged in user with the "developer" user
    When I open the open tickets
    Then the ticket list should show "Webship test nothing"

  Scenario: A ticket the list shows
    Fails with: Expected the ticket list not to show "Exported reports have no date", but it does.
    Given I am a logged in user with the "developer" user
    When I open the open tickets
    Then the ticket list should not show "Exported reports have no date"

  Scenario: A list that is not empty
    Fails with: Expected the ticket list to be empty, but it shows
    Given I am a logged in user with the "developer" user
    When I open the open tickets
    Then the ticket list should be empty

  Scenario: A ticket that does not exist
    Fails with: There is no ticket "Webship test nothing" the managing agent can find.
    Given I am a logged in user with the "developer" user
    When I open the ticket "Webship test nothing"
