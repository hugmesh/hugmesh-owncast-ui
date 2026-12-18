# MULTIUSER-SITUATIONAL + USER-SITUATIONAL coverage — the Broadcast Grants
# console (admin/mod gate whether a stream may broadcast). MANAGE = ADMIN |
# SUPERADMIN admits the console; the list-active + history READ panels are
# SUPERADMIN-only (canManageAll → the bff /superadmin/** reads), so a plain admin
# sees the action form but NOT the panels — the within-console privilege step.
#
# An admin/superadmin governs whether a user's stream may go public: broadcast is
# default-deny and a grant is the only thing that confers it.
#
# @cluster — ships dark; config filters `not @cluster`.
@cluster @owncast-ui @multiuser-situational
Feature: Broadcast grants console — admin gates who may broadcast
  As a domain admin or superadmin
  I want to grant, time out, ban and restore a user's broadcast access
  So that I gate whether each streamer's stream may go public

  Scenario: an admin reaches the grants console and sees the action form (ALLOW)
    Given "e2e-owncast-admin" has a seeded session
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    Then "e2e-owncast-admin" sees the "owncast-grants-title" view
    And "e2e-owncast-admin" sees the grant-action form

  Scenario: a plain admin does NOT see the superadmin-only active-grants + history panels
    Given "e2e-owncast-admin" has a seeded session
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    Then "e2e-owncast-admin" sees the grant-action form
    And "e2e-owncast-admin" does not see the active-grants panel

  Scenario: a superadmin additionally sees the active-grants read panel (MANAGE-ALL)
    Given "e2e-owncast-superadmin" has a seeded session
    When "e2e-owncast-superadmin" navigates to "/owncast/grants"
    Then "e2e-owncast-superadmin" sees the "owncast-grants-title" view
    And "e2e-owncast-superadmin" sees the grant-action form
    And "e2e-owncast-superadmin" sees the active-grants panel

  Scenario: a mod cannot reach the grants console — forbidden (DENY)
    Given "e2e-mod" has a seeded session
    When "e2e-mod" navigates to "/owncast/grants"
    Then "e2e-mod" is sent to the owncast forbidden screen

  Scenario: a streamer cannot reach the grants console — forbidden (DENY)
    Given "e2e-owncast" has a seeded session
    When "e2e-owncast" navigates to "/owncast/grants"
    Then "e2e-owncast" is sent to the owncast forbidden screen
