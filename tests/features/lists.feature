@lists
Feature: The queues, a client's tickets and the search
  The open queue of an agent's departments, the tickets assigned to it, the closed ones, a client's own tickets, and
  the search of the sample tickets.

  Scenario: The open queue shows the agent's departments, and leaves a ticket once it is resolved
    Given there is a ticket "Webship test list"
    And I am a logged in user with the "developer" user
    When I open the open tickets
    Then the ticket list should show "Webship test list"
    And the ticket list should show "The upload error page has no way back"
    And the ticket list should not show "The release checklist of the site"
    And the ticket list should not show "Attachments larger than 2 MB fail"
    When I open the ticket "Webship test list"
    And I set the status of the ticket to "Resolved"
    And I open the open tickets
    Then the ticket list should not show "Webship test list"
    When I open the closed tickets
    Then the ticket list should show "Webship test list"

  Scenario: The tickets assigned to an agent
    Given I am a logged in user with the "developer" user
    When I open the tickets assigned to me
    Then the ticket list should show "The login page does not keep the user name"
    And the ticket list should not show "Exported reports have no date"

  Scenario: A search finds the sample tickets that hold its words
    Given I am a logged in user with the "developer" user
    When I search for "checklist"
    Then the ticket list should not show "The release checklist of the site"
    When I search for "export"
    Then the ticket list should show "Exported reports have no date"

  Scenario: A client's own tickets
    Given I am a logged in user with the "requester" user
    When I open the open tickets
    Then the ticket list should show "Exported reports have no date"
    And the ticket list should not show "The upload error page has no way back"
    When I open the closed tickets
    Then the ticket list should show "A theme of another colour"
