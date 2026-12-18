# REVOCATION MID-SESSION — the flip side of the grant lifecycle: removing the
# grant (or banning) flips the streamer back to fail-closed on their NEXT
# broadcast-affecting request, with no re-login. The second scenario pins the
# bff's documented ban>grant precedence from the VICTIM's perspective: the
# broadcast grant row stays active, yet the ban denies.
#
# HONESTY: real Casdoor sessions (revoke/ban are real writes); each scenario
# builds its OWN precondition (grant → public proven) before revoking it —
# victim-creates-first; exact notice/error texts throughout.
#
# @cluster — drives a LIVE stack; config filters `not @cluster`.
@cluster @owncast-ui @multiuser
Feature: Revocation mid-session — removing a grant or banning flips the streamer fail-closed
  As a domain admin
  I want a revoked or banned streamer denied on their next public flip
  So that broadcast access is live desired-state, not a login-time snapshot

  Scenario: removing the grant mid-session flips the streamer back to fail-closed
    Given "e2e-owncast-admin" signs in with a real Casdoor session
    And "e2e-owncast-admin" has cleared broadcast overrides for "google:streamer-a@example.test"
    Given "e2e-owncast" signs in with a real Casdoor session
    When "e2e-owncast" navigates to "/owncast/stream"
    And "e2e-owncast" sets their stream details to title "Revocation target" and description "Granted then revoked" and saves
    And "e2e-owncast" resets their own stream visibility to internal
    And "e2e-owncast" reloads their stream console
    # Build the precondition inside the scenario: grant, then PROVE it is live.
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    And "e2e-owncast-admin" grants broadcast to "google:streamer-a@example.test"
    Then "e2e-owncast-admin" sees the applied result for "google:streamer-a@example.test" with type "broadcast"
    When "e2e-owncast" tries going public
    Then "e2e-owncast" sees the flip notice "Your stream is now public."
    # Mid-session revocation from the result panel (DELETE .../broadcast/{user}).
    When "e2e-owncast-admin" removes the grant from the result panel
    Then "e2e-owncast-admin" sees the grants notice "Broadcast grant removed for google:streamer-a@example.test."
    # The streamer's next PUBLIC attempt hits the live guard: denied, and the UI
    # resets to the fail-closed disabled+helptext state.
    When "e2e-owncast" flips visibility to internal
    And "e2e-owncast" selects the public visibility option
    Then "e2e-owncast" sees the broadcast-denied flip error
    And "e2e-owncast" sees the public-visibility option disabled
    And "e2e-owncast" sees the broadcast-gate helptext

  Scenario: a ban denies broadcast even while the grant stays active (ban beats grant)
    Given "e2e-owncast-admin" signs in with a real Casdoor session
    And "e2e-owncast-admin" has cleared broadcast overrides for "google:streamer-a@example.test"
    Given "e2e-owncast" signs in with a real Casdoor session
    When "e2e-owncast" navigates to "/owncast/stream"
    And "e2e-owncast" sets their stream details to title "Ban precedence target" and description "Granted and banned" and saves
    And "e2e-owncast" resets their own stream visibility to internal
    And "e2e-owncast" reloads their stream console
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    And "e2e-owncast-admin" grants broadcast to "google:streamer-a@example.test"
    Then "e2e-owncast-admin" sees the applied result for "google:streamer-a@example.test" with type "broadcast"
    When "e2e-owncast" tries going public
    Then "e2e-owncast" sees the flip notice "Your stream is now public."
    # BAN while the broadcast grant is still active — the ban must win.
    When "e2e-owncast-admin" bans "google:streamer-a@example.test" from broadcast
    Then "e2e-owncast-admin" sees the ban-precedence note
    And "e2e-owncast-admin" sees the applied result for "google:streamer-a@example.test" with type "banned"
    When "e2e-owncast" flips visibility to internal
    And "e2e-owncast" selects the public visibility option
    Then "e2e-owncast" sees the broadcast-denied flip error
    And "e2e-owncast" sees the public-visibility option disabled
