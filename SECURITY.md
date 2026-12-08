# Security policy

Report a suspected vulnerability privately through GitHub's private vulnerability
reporting when it is enabled for the repository. Share the package version,
affected behavior and a safe description of the impact. Remove credentials,
private source and customer data before sharing diagnostic material.

Use LoopReview in a disposable Linux environment with a stable repository
snapshot, allowlisted model egress and a disposable loopback MongoDB instance.
Install with lifecycle scripts disabled. A library dependency declares an
install script even though LoopReview itself has no install hooks.

The package reads bounded source and diff text and sends redacted data to the
configured model. It cannot guarantee removal of every secret or personal datum.
The model provider and temporary database receive review information. On forced
termination, dispose of the MongoDB service before reusing the review environment.

No review tool can change source, reach configured MCP servers or send messages.
The Git adapter rejects nonstandard or linked local configuration. Review findings
need human validation before you treat them as vulnerabilities.
