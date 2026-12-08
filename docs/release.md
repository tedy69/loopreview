# Release procedure

The planned initial release is @tedy69/loopreview 0.1.0 from tedy69/loopreview.
Public repository creation, remote pushes and npm publishing require separate
authorization. Use a reviewed commit and keep the release environment protected.

1. Create the public repository under the maintainer account. Commit and push
   the reviewed source. Confirm the CI workflow passes before creating a release
   tag.
2. Confirm the npm package exists under your account. npm Trusted Publishing
   associates a configured package with the CI workload. For a new name,
   npm documents staged publication with an initial placeholder and a 2FA
   approval step. The placeholder can become public even before package content
   is approved. If this bootstrap is needed, obtain authorization first and agree
   on a supported route with the hiring team. The final 0.1.0 must come from
   GitHub Actions.
3. Create a protected GitHub environment named npm. Protect release tags and
   require a reviewer when available. In npm's Trusted Publisher settings, add
   GitHub Actions with owner tedy69, repository loopreview, workflow release.yml
   and environment npm. Give the workflow direct publishing permission for this
   package only. Do not configure a broad account token.
4. After explicit release authorization, push a tag equal to v plus the
   package version. The workflow builds and inspects a tarball outside the
   OIDC job, checks SHA-512 before publishing, and verifies registry bytes
   and attestation metadata in a separate job.
5. Independently verify the final version and integrity against the workflow
   artifact. Check that npm displays provenance linked to the expected commit
   and release workflow. Run npm audit signatures from a clean consumer project
   populated with the released package using scripts disabled. Record the source
   commit, release run, package URL and attestation result before sending them.

A version tag plays the role of release intent. The same approved tarball
travels from build to publish through the workflow artifact. The live npm
publisher grants and protection rules are controlled outside the repository.

[Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) · [Staged publishing](https://docs.npmjs.com/staged-publishing/) · [Provenance](https://docs.npmjs.com/generating-provenance-statements/)
