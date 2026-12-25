# Signed framework package adoption (December 2026)

Align existing direct framework packages in Contracts, Core, Server and the
separately tracked Web Host with the verified signed releases. No new
framework reference, provider integration, order operation or application
policy is introduced.

| Existing references | Signed version |
|---|---|
| Niobium.Abstractions, Niobium.Helper, Niobium.Messaging, Niobium.Finance | 5.0.139 |
| Niobium.Platform.Finance, Niobium.Platform.Finance.Stripe, Niobium.Platform.Captcha.ReCaptcha, Niobium.Platform.Functions | 5.0.139 |
| Niobium.Platform.StorageTable, Niobium.Platform.ServiceBus | 5.0.142 |

Framework source releases: [4ef05708](https://github.com/niobium-nz/Niobium/commit/4ef057081d193c517f72366eaa18cc9fcaa4ae59)
and [59ca7757](https://github.com/niobium-nz/Niobium/commit/59ca77572d04ce58fc0ed1384420fce05dbbc494).
Actual public NuGet package repository commit and signatures were independently
verified. Resolved server/host storage and identity packages are 5.0.142,
with Platform/Abstractions/Helper/Messaging/Finance 5.0.139.

Update the existing Niobium.Invoicing.Contracts reference from 2.0.15 to the
verified signed 2.0.121 package, source commit
[65183927](https://github.com/niobium-nz/Niobium.Invoicing/commit/6518392719bc79f4cd367b989569a64706d99b50).
The earlier preflight of the old dependency surfaced NU1903 for
Microsoft.Bcl.Cryptography 10.0.2
([GHSA-jhxf-6qff-p2jg](https://github.com/advisories/GHSA-jhxf-6qff-p2jg)).
The updated actual official restore uses 10.0.16 in Core, Server, Host and
tests, with no package resolution or audit warnings. The existing
Notification.Contracts reference and its business semantics are unchanged.
Profile 5.0.120 is an existing transitive minimum of Invoicing.Contracts;
there is no independent Store Profile API adoption requiring a redundant
direct dependency.

Cloud proof: complete Release solution and separately maintained
Niobium.Store.Host build both succeeded with 0 warnings/errors. All 49/49
core tests passed, no skips. No external payment, notification, order or
production data operation occurred locally. The unchanged hosted feature
workflow must independently exercise its controlled TEST fixtures and
deployment, and exact-head native and independent reviews remain mandatory
before merging or normal production/package delivery.
