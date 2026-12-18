# DOMAIN VISIBILITY MATRIX — the READ side of the bff's domain-scope chain,
# previously untested (the seed catalogue defined e2e-tenant2-owncast / e2e-tenant2-owncast-admin
# for exactly this and barely used them). Moderation lists are STRICTLY
# domain-pinned (OwncastModerationService: moderatorDomain == validated issuer,
# NO superadmin all-brands bypass), while the superadmin active-grants list
# (/bff/owncast/superadmin/access) is deliberately UNSCOPED — the one
# cross-brand read surface.
#
# STACK REQUIREMENT: this feature is only meaningful on the MULTI-BRAND
# (multi-issuer) e2e stack where domain-a and domain-b are distinct brands
# (app.tenancy.issuers configured; e2e-owncast/e2e-mod/e2e-owncast-admin log in via
# brand A's Casdoor, e2e-tenant2-owncast/e2e-tenant2-owncast-admin via brand B's). On a
# single-issuer stack every principal folds into the `default` domain and the
# NOT-see assertions cannot hold — run this feature only against the
# multi-brand overlay.
#
# HONESTY: victim-creates-first — BOTH streamers create their own streams (real
# sessions, real writes) before any list is read, so the absence assertion is a
# real scoping proof, not an empty-table artefact; each absence check follows a
# presence check on the same settled list.
#
# @cluster — drives a LIVE multi-brand stack; config filters `not @cluster`.
@cluster @owncast-ui @multiuser
Feature: Domain scope visibility — moderation lists are brand-pinned, superadmin grants span brands
  As the owncast platform
  I want moderation reads pinned to the moderator's brand
  So that one brand's staff cannot even see another brand's streams

  Scenario: a mod sees only their own brand's streams in the moderation list
    # Both victims create their streams first — the absence below is scoping,
    # not an unpopulated table.
    Given "e2e-owncast" signs in with a real Casdoor session
    When "e2e-owncast" navigates to "/owncast/stream"
    And "e2e-owncast" sets their stream details to title "Brand A stream" and description "Visible to brand A staff only" and saves
    Given "e2e-tenant2-owncast" signs in with a real Casdoor session
    When "e2e-tenant2-owncast" navigates to "/owncast/stream"
    And "e2e-tenant2-owncast" sets their stream details to title "Brand B stream" and description "Visible to brand B staff only" and saves
    # Brand A's mod: sees the brand-A stream, NOT the brand-B one.
    Given "e2e-mod" signs in with a real Casdoor session
    When "e2e-mod" navigates to "/owncast/moderation"
    Then "e2e-mod" sees a moderation row for "google:streamer-a@example.test"
    And "e2e-mod" does not see a moderation row for "discord:streamer-b@example.test"
    # Symmetric: brand B's admin (inheriting moderation) sees only brand B.
    Given "e2e-tenant2-owncast-admin" signs in with a real Casdoor session
    When "e2e-tenant2-owncast-admin" navigates to "/owncast/moderation"
    Then "e2e-tenant2-owncast-admin" sees a moderation row for "discord:streamer-b@example.test"
    And "e2e-tenant2-owncast-admin" does not see a moderation row for "google:streamer-a@example.test"

  Scenario: the superadmin active-grants list shows grants across brands
    # Each scoped admin grants inside their OWN brand (a scoped admin's write is
    # always stamped with their issuer-derived domain).
    Given "e2e-owncast-admin" signs in with a real Casdoor session
    And "e2e-owncast-admin" has cleared broadcast overrides for "google:streamer-a@example.test"
    Given "e2e-tenant2-owncast-admin" signs in with a real Casdoor session
    And "e2e-tenant2-owncast-admin" has cleared broadcast overrides for "discord:streamer-b@example.test"
    When "e2e-owncast-admin" navigates to "/owncast/grants"
    And "e2e-owncast-admin" grants broadcast to "google:streamer-a@example.test"
    Then "e2e-owncast-admin" sees the applied result for "google:streamer-a@example.test" with type "broadcast"
    When "e2e-tenant2-owncast-admin" navigates to "/owncast/grants"
    And "e2e-tenant2-owncast-admin" grants broadcast to "discord:streamer-b@example.test"
    Then "e2e-tenant2-owncast-admin" sees the applied result for "discord:streamer-b@example.test" with type "broadcast"
    # The superadmin list-active read is UNSCOPED: one list, both brands' rows.
    Given "e2e-owncast-superadmin" signs in with a real Casdoor session
    When "e2e-owncast-superadmin" navigates to "/owncast/grants"
    Then "e2e-owncast-superadmin" sees the active-grants panel
    And "e2e-owncast-superadmin" sees an active-grant row for "google:streamer-a@example.test"
    And "e2e-owncast-superadmin" sees an active-grant row for "discord:streamer-b@example.test"
