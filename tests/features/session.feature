@session
Feature: Logging in and out
  The agents log in on the staff panel and the clients on the portal, each with its user name; a wrong password is
  refused, and logging out ends the session.

  Scenario: An agent logs in on the staff panel and out again
    Given I am not logged in
    When I log in with the "developer" user
    Then I should be logged in as "Developer Test"
    When I log out
    Then I should not be logged in

  Scenario: A client signs in on the portal and out again
    Given I am not logged in
    When I log in with the "requester" user
    Then I should be logged in as "Requester Test"
    When I log out
    Then I should not be logged in

  Scenario: A wrong password is refused
    Given I am not logged in
    When I log in as "nobody" with the password "not-the-right-password"
    Then the login should be refused with "Access denied"
    And I should not be logged in

  Scenario: A session of the registry is put back for the next scenario
    Given I am a logged in user with the "owner" user
    Then I should be logged in as "owner"
    Given I am a logged in user with the "requester" user
    Then I should be logged in as "Requester Test"
