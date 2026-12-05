import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArxivAtomFeed,
  parseClinicalTrialsV2,
  parseGitHubRepos,
  reconstructOpenAlexAbstract,
} from './literatureSearch.ts';

test('reconstructOpenAlexAbstract restores word order from inverted index', () => {
  const inverted = {
    Sentinel: [0],
    water: [1, 4],
    mapping: [2],
    for: [3],
    stress: [5],
  };
  assert.equal(reconstructOpenAlexAbstract(inverted), 'Sentinel water mapping for water stress');
  assert.equal(reconstructOpenAlexAbstract(null), '');
});

test('parseArxivAtomFeed extracts titles, authors, categories, and DOIs', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
    <entry>
      <id>http://arxiv.org/abs/2501.01234v1</id>
      <published>2025-01-12T00:00:00Z</published>
      <title>Sentinel-2 &amp; Hydrological Drought Forecasting</title>
      <summary>Deep learning retrieval of NDWI anomalies.</summary>
      <author><name>A. Bennani</name></author>
      <author><name>L. Moreau</name></author>
      <category term="cs.CV" />
      <arxiv:doi>10.48550/arXiv.2501.01234</arxiv:doi>
    </entry>
  </feed>`;
  const items = parseArxivAtomFeed(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Sentinel-2 & Hydrological Drought Forecasting');
  assert.equal(items[0].year, 2025);
  assert.deepEqual(items[0].authors, ['A. Bennani', 'L. Moreau']);
  assert.equal(items[0].doi, '10.48550/arXiv.2501.01234');
});

test('parseClinicalTrialsV2 parses NCT protocol fields cleanly', () => {
  const parsed = parseClinicalTrialsV2({
    studies: [
      {
        protocolSection: {
          identificationModule: {
            nctId: 'NCT05551234',
            briefTitle: 'Hydration Biomarker Study',
            organization: { fullName: 'CHU Rabat' },
          },
          statusModule: {
            overallStatus: 'RECRUITING',
            startDateStruct: { date: '2025-03' },
          },
          designModule: { phases: ['PHASE2'] },
          conditionsModule: { conditions: ['Dehydration'] },
          descriptionModule: { briefSummary: 'Evaluating renal biomarkers.' },
        },
      },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'NCT05551234');
  assert.equal(parsed[0].statusLabel, 'RECRUITING');
  assert.equal(parsed[0].year, 2025);
});

test('parseGitHubRepos normalizes GitHub Search API repositories', () => {
  const repos = parseGitHubRepos({
    items: [
      {
        id: 42,
        full_name: 'awesome-spectral-indices/awesome-spectral-indices',
        owner: { login: 'awesome-spectral-indices' },
        updated_at: '2026-02-01T10:00:00Z',
        language: 'Python',
        stargazers_count: 1450,
        description: 'Catalogue of spectral indices',
        html_url: 'https://github.com/awesome-spectral-indices/awesome-spectral-indices',
        topics: ['sentinel-2', 'remote-sensing'],
        license: { spdx_id: 'MIT' },
      },
    ],
  });
  assert.equal(repos.length, 1);
  assert.equal(repos[0].citationCount, 1450);
  assert.equal(repos[0].statusLabel, 'MIT');
});
