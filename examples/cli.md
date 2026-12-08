# CLI example

In a disposable review environment with authorized model and database setup,
review staged changes and save the report without overwriting any existing file.

```sh
loopreview diff --staged --format markdown --output staged-review.md --fail-on high
```

Before committing, inspect each cited line and decide whether the recommendation
applies. Exit 2 means the review did not complete cleanly.
