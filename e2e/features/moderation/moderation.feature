# MULTIUSER-SITUATIONAL coverage — the moderation view (the mod moderates).
# MODERATE = MOD | ADMIN | SUPERADMIN admits the view; a streamer or plain user
# is forbidden. The mod reviews streams in their brand and acts (Hide forces
# internal; Kill bans broadcast; Restore lifts a ban) — moderation is
# domain-scoped to the mod's brand.
#
# @cluster — ships dark; config filters `not @cluster`.
@cluster @owncast-ui @multiuser-situational
Feature: Moderation view — a mod moderates streams in their brand
  As a mod, admin or superadmin
  I want to review streams and hide or kill ones that violate the rules
  So that broadcast stays within the brand's rules

  Scenario: a mod reaches the moderation view (ALLOW)
    Given "e2e-mod" has a seeded session
    When "e2e-mod" navigates to "/owncast/moderation"
    Then "e2e-mod" sees the "owncast-moderation-feed" view

  Scenario: an admin inherits the moderation view (ALLOW)
    Given "e2e-owncast-admin" has a seeded session
    When "e2e-owncast-admin" navigates to "/owncast/moderation"
    Then "e2e-owncast-admin" sees the "owncast-moderation-feed" view

  Scenario: a mod hides a public stream in their brand and the streamer's console goes private
    # HONEST multiuser flow — real Casdoor sessions (the Hide POST is a real
    # write; a seeded localStorage session carries no bff cookie) and
    # victim-creates-first: the streamer creates their own stream and goes
    # public (via a real admin grant) BEFORE the mod acts, and the mod's Hide is
    # proven from BOTH sides — the moderation row flips to internal AND the
    # victim's own console shows the forced visibility.
    Given "e2e-owncast-admin" signs in with a real Casdoor session
    And "e2e-owncast-admin" has cleared broadcast overrides for "google:streamer-a@example.test"
    Given "e2e-owncast" signs in with a real Casdoor session
    When "e2e-owncast" navigates to "/owncast/stream"
    And "e2e-owncast" sets their stream details to title "Hide target" and description "About to be moderated" and saves
    And "e2e-owncast" resets their own stream visibility to internal
    And "e2e-owncast" reloads their stream console
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    And "e2e-owncast-admin" grants broadcast to "google:streamer-a@example.test"
    Then "e2e-owncast-admin" sees the applied result for "google:streamer-a@example.test" with type "broadcast"
    When "e2e-owncast" tries going public
    Then "e2e-owncast" sees the flip notice "Your stream is now public."
    Given "e2e-mod" signs in with a real Casdoor session
    When "e2e-mod" navigates to "/owncast/moderation"
    Then "e2e-mod" sees the "owncast-moderation-feed" view
    And "e2e-mod" sees a moderation row for "google:streamer-a@example.test"
    And "e2e-mod" sees the moderation row visibility "public" for "google:streamer-a@example.test"
    When "e2e-mod" hides the stream of "google:streamer-a@example.test"
    Then "e2e-mod" sees the moderation notice "Stream of google:streamer-a@example.test is now private."
    And "e2e-mod" sees the moderation row visibility "internal" for "google:streamer-a@example.test"
    And "e2e-mod" sees the hide action disabled with helptext on the row for "google:streamer-a@example.test"
    # The streamer consequence — the victim's own console reflects the forced flip.
    When "e2e-owncast" reloads their stream console
    Then "e2e-owncast" sees current visibility "internal"

  Scenario: a streamer cannot reach the moderation view — forbidden (DENY)
    Given "e2e-owncast" has a seeded session
    When "e2e-owncast" navigates to "/owncast/moderation"
    Then "e2e-owncast" is sent to the owncast forbidden screen

  Scenario: a plain user cannot reach the moderation view — forbidden (DENY)
    Given "e2e-user" has a seeded session
    When "e2e-user" navigates to "/owncast/moderation"
    Then "e2e-user" is sent to the owncast forbidden screen
