@portal
Feature: The client portal
  A guest opens a ticket with its address; a client opens one signed in, sees its own tickets and their replies, never
  the agents' internal notes, and replies.

  Scenario: A guest opens a ticket
    Given there is no ticket "Webship test guest"
    And I am not logged in
    When I open a new ticket "Webship test guest" as "Webship Guest" from "webship.guest@example.com"
    Then the ticket should be opened

  Scenario: A client opens a ticket, which is open and in Support
    Given there is no ticket "Webship test opened"
    And I am a logged in user with the "requester" user
    When I open a new ticket "Webship test opened" with the message "The page title shows the old name."
    Then the ticket should be opened
    And the status of the ticket should be "Open"
    And the department of the ticket should be "Support"
    And the ticket should show the message "The page title shows the old name." by "Requester Test"

  Scenario: A client reads its ticket's reply but not the internal note, and replies
    Given there is a ticket "Webship test client" from the "requester" user
    And I am a logged in user with the "developer" user
    When I open the ticket "Webship test client"
    And I reply "Checked on the test site" to the ticket
    And I post the internal note "Only the agents see this" on the ticket
    Given I am a logged in user with the "requester" user
    When I open the ticket "Webship test client"
    Then the ticket should show the reply "Checked on the test site" by "Developer Test"
    And the ticket should not show "Only the agents see this"
    When I reply "It happens in every browser" to the ticket
    Then the ticket should show the message "It happens in every browser" by "Requester Test"
