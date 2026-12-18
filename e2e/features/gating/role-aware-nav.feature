# USER-SITUATIONAL coverage — the role-aware console nav (owncast-console.
# component.ts visibleItems()). The console SHOWS only the nav items a role can
# use (defence-in-depth; the child guards + bff are authoritative): a plain
# STREAMER sees only "My Stream"; a MOD additionally sees Moderation; an ADMIN
# additionally sees Broadcast grants; a SUPERADMIN sees everything; a user with
# NONE of the owncast roles sees an EMPTY menubar (the feature greyed-out / no-
# access surface for the optional streaming service).
#
# This is the UI half of the feature-gating story: when a role can't use a part
# of the optional owncast service, the console never offers it — and a user with
# no owncast access reaches the mount but sees nothing actionable and is bounced
# to the in-remote forbidden screen by the default route (which sends every
# other role to the first view it can open: stream, else grants, else moderation).
#
# @cluster — ships dark; config filters `not @cluster`.
@cluster @owncast-ui @user-situational
Feature: Role-aware owncast console nav — each role sees only what it can use
  As the owncast console shell
  I want the nav to show only the views a role may use
  So that the optional streaming service degrades gracefully per role

  Scenario: a streamer sees only the My Stream nav link
    Given "e2e-owncast" has a seeded session
    When "e2e-owncast" navigates to "/owncast/stream"
    Then "e2e-owncast" sees the "stream" nav link
    And "e2e-owncast" does not see the "grants" nav link
    And "e2e-owncast" does not see the "moderation" nav link

  Scenario: a mod sees Moderation but not Broadcast grants
    Given "e2e-mod" has a seeded session
    When "e2e-mod" navigates to "/owncast/moderation"
    Then "e2e-mod" sees the "moderation" nav link
    And "e2e-mod" does not see the "grants" nav link

  Scenario: an admin sees My Stream, Broadcast grants and Moderation
    Given "e2e-owncast-admin" has a seeded session
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    Then "e2e-owncast-admin" sees the "stream" nav link
    And "e2e-owncast-admin" sees the "grants" nav link
    And "e2e-owncast-admin" sees the "moderation" nav link

  Scenario: a superadmin sees every owncast nav link
    Given "e2e-owncast-superadmin" has a seeded session
    When "e2e-owncast-superadmin" navigates to "/owncast/grants"
    Then "e2e-owncast-superadmin" sees the "stream" nav link
    And "e2e-owncast-superadmin" sees the "grants" nav link
    And "e2e-owncast-superadmin" sees the "moderation" nav link

  Scenario: a user with no owncast role sees an empty console nav (greyed-out / no access)
    Given "e2e-user" has a seeded session
    When "e2e-user" navigates to "/owncast/forbidden"
    Then "e2e-user" sees an empty owncast console nav
