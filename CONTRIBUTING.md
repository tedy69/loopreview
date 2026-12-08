# Contributing

Use synthetic fixtures and keep changes focused on the CLI, SDK or review
boundaries. Run npm ci --ignore-scripts in a disposable environment, then run
npm run lint, npm run typecheck, npm run build and npm test. Run the package
inspector on a locally packed release before changing distribution rules.

Keep Openloops and Nanosaas pinned until their new versions, advisories and
published artifacts have been reviewed. Keep real provider keys, private
repositories, production data and assessment correspondence out of tests.
