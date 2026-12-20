// Commits files to the branch through GitHub's API, which signs the commit, so a rule that
// requires signed commits on main still accepts the nightly data refresh.
// Usage (in Actions): node tools/commit-files.mjs "<message>" <file>...
import { readFileSync } from "node:fs";

const [message, ...files] = process.argv.slice(2);
const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_SHA } = process.env;
if (!message || files.length === 0 || !GITHUB_TOKEN) {
  console.error('Usage: GITHUB_TOKEN=… node tools/commit-files.mjs "<message>" <file>...');
  process.exit(2);
}

const query = `mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid url } }
}`;
const input = {
  branch: { repositoryNameWithOwner: GITHUB_REPOSITORY, branchName: GITHUB_REF_NAME },
  // Refuses to commit if main moved since the job checked it out.
  expectedHeadOid: GITHUB_SHA,
  message: { headline: message },
  fileChanges: { additions: files.map((path) => ({ path, contents: readFileSync(path).toString("base64") })) },
};
const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { authorization: `bearer ${GITHUB_TOKEN}`, "content-type": "application/json" },
  body: JSON.stringify({ query, variables: { input } }),
});
const body = await response.json();
if (!response.ok || body.errors) {
  console.error(JSON.stringify(body.errors ?? body, null, 2));
  process.exit(1);
}
console.log(body.data.createCommitOnBranch.commit.url);
