@permissions
Feature: What each account may see and do
  An agent sees the departments it has access to and nothing else; the View only role reads but does not reply; a
  client sees its own tickets only.

  Scenario: A viewer reads a ticket of Support but may not reply to it
    Given I am a logged in user with the "viewer" user
    When I open the ticket "Exported reports have no date"
    Then the status of the ticket should be "Open"
    And I should not be able to reply to the ticket

  Scenario: A department an agent has no access to
    Given I am a logged in user with the "viewer" user
    Then I should be refused the ticket "The upload error page has no way back"
    Given I am a logged in user with the "developer" user
    Then I should be refused the ticket "The release checklist of the site"
    When I open the ticket "The upload error page has no way back"
    Then the department of the ticket should be "Maintenance"

  Scenario: A client and someone else's ticket
    Given I am a logged in user with the "requester" user
    When I open the ticket "Exported reports have no date"
    Then the status of the ticket should be "Open"
    And I should be refused the ticket "The release checklist of the site"
