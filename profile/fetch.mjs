import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set; skipping GitHub data fetch. The renderer will use labelled sample data.');
  process.exit(0);
}
const config = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./config.json', import.meta.url), 'utf8'));
const query = `query($login:String!){ user(login:$login){ name login avatarUrl url followers{totalCount} contributionsCollection(from:$from,to:$to){ contributionCalendar{totalContributions weeks{contributionDays{date contributionCount weekday}}} } repositories(first:100, ownerAffiliations:OWNER, orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{name url description stargazerCount forkCount primaryLanguage{name color} languages(first:10,orderBy:{field:SIZE,direction:DESC}){edges{size node{name color}}} defaultBranchRef{target{... on Commit{history(first:1){totalCount nodes{oid messageHeadline committedDate additions deletions}}}}}}} pullRequests(first:100, states:MERGED){totalCount} issues(first:100, states:CLOSED){totalCount} } }`;
const response = await fetch('https://api.github.com/graphql', {method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}, body:JSON.stringify({query,variables:{login:config.username,from:`${new Date().getUTCFullYear()}-01-01T00:00:00Z`,to:`${new Date().getUTCFullYear()}-12-31T23:59:59Z`}})});
if (!response.ok) throw new Error(`GitHub API ${response.status}: ${await response.text()}`);
const payload = await response.json();
if (payload.errors?.length) throw new Error(payload.errors.map(e=>e.message).join('; '));
const u = payload.data.user;
if (!u) throw new Error(`GitHub user ${config.username} was not found.`);
const repos = u.repositories.nodes;
const commits = repos.flatMap(r => r.defaultBranchRef?.target?.history?.nodes ?? []);
const commitTotal = repos.reduce((n,r)=>n+(r.defaultBranchRef?.target?.history?.totalCount ?? 0),0);
const languageTotals = {};
for (const r of repos) for (const e of (r.languages?.edges ?? [])) languageTotals[e.node.name] = (languageTotals[e.node.name] ?? 0) + e.size;
const stars = repos.reduce((n,r)=>n+r.stargazerCount,0);
const data = {
  fetchedAt:new Date().toISOString(), username:u.login, avatarUrl:u.avatarUrl,
  followers:u.followers.totalCount, contributions:u.contributionsCollection.contributionCalendar.totalContributions,
  weeks:u.contributionsCollection.contributionCalendar.weeks,
  commits:commitTotal, pullRequests:u.pullRequests.totalCount, issues:u.issues.totalCount,
  stars, repos:u.repositories.totalCount,
  languages:Object.entries(languageTotals).sort((a,b)=>b[1]-a[1]).map(([name,size])=>({name,size})),
  repositories:repos.map(r=>({name:r.name,url:r.url,description:r.description,stars:r.stargazerCount,language:r.primaryLanguage?.name ?? 'Other',languageColor:r.primaryLanguage?.color ?? '#999999'})),
  recentCommits:commits.sort((a,b)=>b.committedDate.localeCompare(a.committedDate)).slice(0,20)
};
const out = new URL('./data/github.json', import.meta.url);
await mkdir(dirname(out.pathname),{recursive:true});
await writeFile(out,JSON.stringify(data,null,2));
console.log(`Fetched public GitHub data for ${u.login}: ${data.repos} repositories, ${data.contributions} contributions.`);
