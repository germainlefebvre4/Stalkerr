# Spec Delta

## ADDED Requirements

### Requirement: SPA Shell Is Revalidated On Every Load
The frontend Nginx container SHALL serve the SPA shell (`/`, `/index.html`, and any path answered by the `index.html` fallback) with the response header `Cache-Control: no-cache`, so a browser or home-screen web app never opens the shell without revalidating it through the Ingress.

#### Scenario: Root document carries no-cache
- **WHEN** a client requests `/`
- **THEN** the response SHALL include `Cache-Control: no-cache`

#### Scenario: Client-side route falls back to the shell
- **WHEN** a client requests an unknown path such as `/some/route` that is answered with `index.html`
- **THEN** the response SHALL include `Cache-Control: no-cache`

### Requirement: Hashed Static Assets Remain Cacheable
The frontend Nginx container SHALL serve the content-hashed build files under `/assets/` with a long-lived cache policy (`Cache-Control: public, max-age=31536000, immutable`), so that revalidating the SPA shell does not force a re-download of the application bundles.

#### Scenario: Hashed bundle is cacheable
- **WHEN** a client requests a file under `/assets/`
- **THEN** the response SHALL include `Cache-Control: public, max-age=31536000, immutable`
