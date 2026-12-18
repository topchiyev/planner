Feature: Board ticketing
  Scenario: Every card and copy gets a fresh choice on a ticket-enabled board
    Given the user is logged in with email or username "demo" and password "demo"
    And a fresh board with ticket prefix WS is open
    When I start adding a card with the keyboard
    Then the composer asks for a kind before a title
    When I create a "Bug fix request" named "Fix the filter"
    Then the composer asks for a kind before a title
    When I create a "Generic" named "Notes"
    And I copy and paste the Generic card
    Then the composer asks for a kind before a title
    When I choose "Feature request" for the copy
    Then both ticket references survive a reload
    And the bug details show its fixed classification
