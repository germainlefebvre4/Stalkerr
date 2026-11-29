# Spec Delta

## Purpose

Defines how the dashboard detects that the upstream authentication session (enforced by the reverse proxy in front of the app) has been lost, and recovers by forcing a top-level navigation to the login flow instead of staying stuck on data-fetch errors.

## ADDED Requirements

### Requirement: Authentication Loss Detection on API Calls
The frontend SHALL treat an API call as a possible loss of authentication when it fails with HTTP status `401` or `403`, or with a network-level failure (`TypeError`). It SHALL then confirm the loss with a same-origin probe of `/health` made with manual redirect handling before taking any recovery action.

#### Scenario: API call returns 401
- **WHEN** an `/api/v1` request receives HTTP `401`
- **THEN** the frontend SHALL run the authentication probe before surfacing the error to the user

#### Scenario: API call fails at network level
- **WHEN** an `/api/v1` request fails with a network-level error (for example a blocked cross-origin redirect to the identity provider)
- **THEN** the frontend SHALL run the authentication probe before surfacing the error to the user

#### Scenario: API call succeeds
- **WHEN** an `/api/v1` request receives a successful response
- **THEN** the frontend SHALL NOT run the authentication probe

### Requirement: Authentication Probe Verdict
The authentication probe SHALL conclude that authentication is lost only when the probe response is an opaque redirect or has status `401` or `403`. A probe that succeeds, fails with another HTTP status, or fails at network level SHALL NOT be treated as an authentication loss.

#### Scenario: Proxy redirects the probe to the login page
- **WHEN** the probe of `/health` is answered by a redirect that the browser reports as an opaque redirect
- **THEN** the frontend SHALL conclude that authentication is lost

#### Scenario: Probe succeeds
- **WHEN** the probe of `/health` returns a successful response
- **THEN** the frontend SHALL NOT trigger a recovery and SHALL surface the original API error through its normal error handling

#### Scenario: Device is offline
- **WHEN** the probe fails at network level
- **THEN** the frontend SHALL NOT trigger a recovery and SHALL surface the original API error through its normal error handling

### Requirement: Recovery by Page Reload
When authentication is concluded lost, the frontend SHALL reload the page so that the navigation traverses the authentication proxy and reaches the login flow, instead of remaining on the current screen with failed data requests.

#### Scenario: Expired session triggers login navigation
- **WHEN** an API call fails and the authentication probe concludes that authentication is lost
- **THEN** the frontend SHALL reload the page

### Requirement: Foreground Re-check
The frontend SHALL run the authentication probe when the page becomes visible again after having been hidden, and SHALL recover as defined above if authentication is lost, without waiting for the next API call or polling tick.

#### Scenario: Suspended app returns to the foreground with an expired session
- **GIVEN** the app was backgrounded and the authentication session expired meanwhile
- **WHEN** the app becomes visible again
- **THEN** the frontend SHALL run the authentication probe and reload the page if authentication is lost

#### Scenario: App returns to the foreground with a valid session
- **WHEN** the app becomes visible again and the probe succeeds
- **THEN** the frontend SHALL NOT reload the page

### Requirement: Recovery Loop Guard
The frontend SHALL perform at most one authentication-recovery reload within a guard window of 60 seconds. When the guard blocks a recovery, the frontend SHALL fall back to its normal error handling. The guard SHALL keep working, without throwing, when browser storage is unavailable.

#### Scenario: Reload does not fix the problem
- **GIVEN** a recovery reload happened less than 60 seconds ago
- **WHEN** authentication is concluded lost again
- **THEN** the frontend SHALL NOT reload again and SHALL surface the original API error

#### Scenario: Guard window elapsed
- **GIVEN** the last recovery reload happened more than 60 seconds ago
- **WHEN** authentication is concluded lost
- **THEN** the frontend SHALL reload the page

#### Scenario: Browser storage unavailable
- **WHEN** reading or writing the guard state throws
- **THEN** the frontend SHALL NOT throw and SHALL still perform at most one reload per page load
