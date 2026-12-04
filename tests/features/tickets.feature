@tickets
Feature: Working a ticket on the staff panel
  An agent replies, posts an internal note, assigns a ticket, transfers it and takes it through its statuses. What a
  scenario makes goes after it.

  Scenario: A developer works a ticket
    Given there is a ticket "Webship test work"
    And I am a logged in user with the "developer" user
    When I open the ticket "Webship test work"
    Then the status of the ticket should be "Open"
    And the ticket should not be assigned
    When I reply "Checked on the test site" to the ticket
    Then the ticket should show the reply "Checked on the test site" by "Developer Test"
    And the ticket should be assigned to "Developer Test"
    When I post the internal note "The form forgets the field" on the ticket
    Then the ticket should show the internal note "The form forgets the field" by "Developer Test"
    When I set the status of the ticket to "Resolved"
    Then the status of the ticket should be "Resolved"
    When I set the status of the ticket to "Open"
    Then the status of the ticket should be "Open"

  Scenario: An owner assigns a ticket and transfers it
    Given there is a ticket "Webship test owner"
    And I am a logged in user with the "owner" user
    When I open the ticket "Webship test owner"
    And I assign the ticket to "Developer Test"
    Then the ticket should be assigned to "Developer Test"
    When I transfer the ticket to the department "Maintenance"
    Then the department of the ticket should be "Maintenance"

  Scenario: The sample ticket's thread, assignee and department
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the status of the ticket should be "Open"
    And the department of the ticket should be "Support"
    And the ticket should be assigned to "Developer Test"
    And the ticket should show the message "After a wrong password the form is empty again." by "Requester Test"
    And the ticket should show the reply "Reproduced on the test site." by "Developer Test"
    And the ticket should show the internal note "The session cookie is set too late." by "Owner Test"
