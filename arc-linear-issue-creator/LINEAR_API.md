# Linear API recipes

Endpoint `https://api.linear.app/graphql`. Send the personal API key as the bare `Authorization` header value, with no `Bearer`. Keys are created at Linear > Settings > Account > API > Personal API Keys and need write access to the team.

## Read the context

### Find team ID from key

```graphql
{
  teams {
    nodes { id name key }
  }
}
```

Match the user-provided team key (e.g., `ARC`) to get the `teamId`.

### Find project (if specified)

```graphql
{
  team(id: "<teamId>") {
    projects {
      nodes { id name }
    }
  }
}
```

Match by name. If not found, inform the user they need to create it in Linear first.

### Determine W-number high-water mark

```graphql
{
  issues(filter: { team: { key: { eq: "<TEAM_KEY>" } } }, first: 100, orderBy: createdAt) {
    nodes { title }
  }
}
```

Extract `W-\d{6}` from titles, find the maximum. If none exist, start at `W-000001`.

### Get existing labels

```graphql
{
  team(id: "<teamId>") {
    labels {
      nodes { id name }
    }
  }
}
```

Cache label IDs to avoid duplicates.

## Create a label

```graphql
mutation {
  issueLabelCreate(input: {
    name: "<label-name>",
    teamId: "<teamId>"
  }) {
    success
    issueLabel { id name }
  }
}
```

## Create an issue

```graphql
mutation CreateIssue($input: IssueCreateInput!) {
  issueCreate(input: $input) {
    success
    issue {
      id
      identifier
      url
    }
  }
}
```

```json
{
  "input": {
    "title": "[W-000001] Repository scaffold and CI/CD",
    "description": "<full story body>",
    "teamId": "<teamId>",
    "projectId": "<projectId>",
    "labelIds": ["<epicLabelId>", "<priorityLabelId>", "<sizeLabelId>"]
  }
}
```

### Loop in Python

```python
import json, os, time, urllib.request

API_KEY = os.environ["LINEAR_API_KEY"]
ENDPOINT = "https://api.linear.app/graphql"

def gql(query, variables=None):
    payload = {"query": query}
    if variables:
        payload["variables"] = variables
    req = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": API_KEY,
        },
    )
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read())

# Create issues in a loop
for i, issue in enumerate(issues):
    result = gql(CREATE_MUTATION, {"input": { ... }})
    # Track result
    if (i + 1) % 5 == 0:
        time.sleep(0.5)
```

### curl, for a few issues

```bash
curl -s -X POST https://api.linear.app/graphql \
  -H "Content-Type: application/json" \
  -H "Authorization: $LINEAR_API_KEY" \
  -d '{"query": "mutation { issueCreate(input: { title: \"...\", description: \"...\", teamId: \"...\", labelIds: [\"...\"] }) { success issue { identifier url } } }"}'
```

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| `401 Unauthorized` | Invalid or expired API key | Re-generate at Linear Settings > API > Personal API Keys |
| `Team not found` | Wrong team key | Run teams query to list available keys |
| `Label already exists` | Duplicate creation attempt | Query existing labels first, skip matches |
| Rate limit errors | Too many requests | Increase pause interval between batches |
| Missing project | Project doesn't exist yet | User must create it in Linear dashboard first |
| W-number collision | Concurrent issue creation | Re-query high-water mark before each batch |
