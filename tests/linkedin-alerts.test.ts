import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml, parseLinkedInAlert, parsePlain } from "../src/lib/gmail/linkedin-alerts";

const AT = "2026-12-13T08:00:00.000Z";

test("plain-text alert: title, company, location above each View job link", () => {
  const text = `Your job alert for business development crypto
3 new jobs match your preferences.

Head of Business Development
Acme Exchange
European Union (Remote)
View job: https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc%3D&refId=x

---------------------------------------------------------

VIP Manager
Lucky Labs
Malta (Hybrid)
Actively recruiting
View job: https://www.linkedin.com/comm/jobs/view/4012345679/?trackingId=def

---------------------------------------------------------

Growth Lead
Chain Co · Remote
View job: https://www.linkedin.com/comm/jobs/view/4012345680/

See all jobs: https://www.linkedin.com/comm/jobs/search/?keywords=crypto
Unsubscribe: https://www.linkedin.com/comm/psettings/email-unsubscribe`;
  const jobs = parsePlain(text, AT);
  assert.equal(jobs.length, 3);
  assert.deepEqual(
    jobs.map((j) => [j.title, j.company_name, j.location_raw, j.workplace_type, j.url, j.source_job_id]),
    [
      ["Head of Business Development", "Acme Exchange", "European Union (Remote)", "remote", "https://www.linkedin.com/jobs/view/4012345678/", "linkedin:4012345678"],
      ["VIP Manager", "Lucky Labs", "Malta (Hybrid)", "hybrid", "https://www.linkedin.com/jobs/view/4012345679/", "linkedin:4012345679"],
      ["Growth Lead", "Chain Co", "Remote", "remote", "https://www.linkedin.com/jobs/view/4012345680/", "linkedin:4012345680"],
    ],
  );
  assert.equal(jobs[0].source, "email_alert");
});

test("HTML alert: title is the job link, company and location follow", () => {
  const html = `<table><tr><td><img src="logo.png"></td><td>
    <a href="https://www.linkedin.com/comm/jobs/view/4099999901/?trackingId=a&amp;refId=b" class="title">Partnerships Manager &amp; KOL Lead</a>
    <p>Wallet Inc · Remote</p><p>3 connections work here</p>
    <a href="https://www.linkedin.com/comm/jobs/view/4099999901/?x=1">Apply now</a>
  </td></tr><tr><td>
    <a href="https://www.linkedin.com/comm/jobs/view/4099999902/"><span>Senior CRM Manager</span></a>
    <p>Casino Group</p><p>Gzira, Malta (On-site)</p>
  </td></tr></table>
  <a href="https://www.linkedin.com/comm/jobs/search/">See all jobs</a>`;
  const jobs = parseHtml(html, AT);
  assert.deepEqual(
    jobs.map((j) => [j.title, j.company_name, j.location_raw, j.workplace_type]),
    [
      ["Partnerships Manager & KOL Lead", "Wallet Inc", "Remote", "remote"],
      ["Senior CRM Manager", "Casino Group", "Gzira, Malta (On-site)", "onsite"],
    ],
  );
});

test("slugged job URLs and the better of the two parts are used", () => {
  const plain = "Community Manager\nhttps://www.linkedin.com/jobs/view/community-manager-at-dao-co-4011111111?trk=x";
  const html = `<a href="https://www.linkedin.com/jobs/view/community-manager-at-dao-co-4011111111?trk=x">Community Manager</a><div>DAO Co</div><div>Worldwide (Remote)</div>`;
  const [j] = parseLinkedInAlert({ plain, html }, AT);
  assert.equal(j.company_name, "DAO Co");
  assert.equal(j.url, "https://www.linkedin.com/jobs/view/4011111111/");
  assert.equal(parseLinkedInAlert({ plain: "no jobs here", html: null }, AT).length, 0);
});
