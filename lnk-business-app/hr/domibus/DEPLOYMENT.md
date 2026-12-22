# LNK BUSINESS HR — dedicated AS4 DEMO deployment plan

Status: staging tooling only; not installed, not certified and not connected.
Preserve existing Slovenian FURS. No changes to its credentials, server, domain,
firewall, database or production routes.

## Target
- Separate EU Linux VM. LNK low-volume demo sizing target: 2+ vCPU, 4+ GiB RAM,
  25+ GiB free disk (not official vendor minimum; load-test before production).
- Domibus 5.2.2.3 Jakarta EE 10, patched 18 December 2026; Tomcat 10.1,
  Temurin or Oracle JDK 21, MySQL 8.4. Update bundled Tomcat to current secure
  release before any exposure.
- Access-point certificate and signing keys separate from Slovenia, private
  secret storage, encrypted backups; configure trust/revocation and rotation.
- Internet ingress only through a restricted HTTPS reverse proxy/WAF to exact
  MSH path /domibus/services/msh. No external admin, REST, database, broker or
  backend plugin ports. The admin interface and backend integration stay private.
- A demo-only hostname is to be chosen after the VM exists; do not change DNS.
- Use only synthetic documents in DEMO; real invoice dispatch disabled.

## Read-only preflight and staging
Copy these repo files to a dedicated demo host and run:
    python3 preflight.py --directory .
After independently confirming the host is exclusive to this DEMO:
    python3 preflight.py --dedicated-demo-host --directory .
Only if it passes, download a verified official ZIP (no installation):
    python3 preflight.py --dedicated-demo-host --directory . --stage
The script pins the release SHA-256 from the official release site, refuses
redirects/overwrites, and does not extract or execute the artifact. Actual
installation and database configuration follow vendor instructions on that VM.

## Required before service activation
1. Prepare EU-hosted infrastructure, independent DB, restricted operation,
   restore drill, secrets and certificate trust.
2. Install official patch and update bundled app server following vendor
   documentation. Configure HR P-mode, MPS and AS4 signed receipts with
   official DEMO access-point credentials and confirm ambiguous profile values.
3. Pass official exchange, fiscalization, reporting and MPS scenarios through
   the Croatian conformity portal. No local simulation constitutes approval.
4. For commercial intermediary service offered to other taxpayers, satisfy
   Croatia's Fiscalization Act articles 58–62: contractual relationships,
   information-security documentation, valid ISO/IEC 27001 certificate,
   EU-only information system/data transfer commitment, scope declaration,
   successful conformity testing and confirmation by the tax authority.
   Confirm LNK's Croatian OIB and eligibility; do not assume Slovenian
   registration or certificate substitutes for Croatian approval.
5. Connect authenticated tenant outbox/inbox, verify actual delivery receipts,
   complete production validation and customer authorizations before activation.

Sources checked 22 December 2026:
- https://ec.europa.eu/digital-building-blocks/sites/spaces/DIGITAL/pages/991265649/Domibus%2B-%2Bv5.2.2
- https://ec.europa.eu/digital-building-blocks/sites/spaces/DIGITAL/pages/710118686/Domibus%2Bsecure%2Bdeployment%2Brecommendations
- https://porezna.gov.hr/fiskalizacija/api/dokumenti/140
- https://porezna.gov.hr/fiskalizacija/bezgotovinski-racuni/bezgotovinski-racuni-novosti/o/pokrenut-portal-za-testiranje
- https://narodne-novine.nn.hr/clanci/sluzbeni/2025_06_89_1233.html
