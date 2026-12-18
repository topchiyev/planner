Feature: Planner's shared appearance

  Scenario Outline: Sign-in follows device appearance and the header fits the viewport
    Given a <width> pixel wide viewport with <mode> device appearance
    And the user navigates to the login page
    Then the centered sign-in form uses the <mode> Planner palette
    When the user logs in with email or username "demo" and password "demo" via the web UI
    Then the user should be redirected to the home page
    And the shared header shows the <logo> Planner logo
    When the user opens About from the account menu
    Then the About dialog shows the full logo and a readable close control in <mode> mode

    Examples:
      | width | mode  | logo    |
      | 375   | light | compact |
      | 1280  | light | full    |
      | 375   | dark  | compact |
      | 1280  | dark  | full    |

  Scenario: Home tiles, favorites and controls follow appearance without replacing custom covers
    Given a 375 pixel wide viewport with light device appearance
    And the user is logged in with email or username "demo" and password "demo"
    When the home page shows a favorite project and a project with a gradient
    Then the home page uses the light project palette
    When the device appearance changes to dark
    Then the home page uses the dark project palette

  Scenario: Account appearance overrides the device and persists across reloads
    Given a 375 pixel wide viewport with light device appearance
    And the user is logged in with email or username "demo" and password "demo"
    When the user opens the account appearance setting
    And the user chooses the Dark account appearance
    Then Planner uses the dark appearance
    When the workspace is reloaded
    Then Planner uses the dark appearance
    When the user opens the account appearance setting
    And the device appearance changes to dark
    And the user chooses the Light account appearance
    Then Planner uses the light appearance
    When the user chooses the System account appearance
    Then Planner uses the dark appearance
    When the device appearance changes to light
    Then Planner uses the light appearance

  Scenario Outline: Secondary dialogs remain readable
    Given a 375 pixel wide viewport with <mode> device appearance
    And the user is logged in with email or username "demo" and password "demo"
    When the user opens Keyboard shortcuts
    Then the shortcut title, keys and descriptions use the <mode> palette
    When the user opens two-factor setup
    Then the setup instructions and manual key use the <mode> palette

    Examples:
      | mode  |
      | light |
      | dark  |
