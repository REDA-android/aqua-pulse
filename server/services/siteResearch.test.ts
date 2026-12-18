import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractInteractionCitations,
  extractInteractionText,
  parseSiteResearchReport,
} from './siteResearch.ts';

test('extractInteractionCitations deduplicates url_citation and google_search_result URLs and keeps search queries', () => {
  const sampleOutputs = [
    {
      type: 'google_search_call',
      arguments: {
        queries: ['Richat Structure geology Mauritania', 'Guelb er Richat USGS'],
      },
    },
    {
      type: 'google_search_result',
      result: [
        {
          title: 'NASA Earth Observatory - Richat Structure',
          url: 'https://earthobservatory.nasa.gov/images/richat',
          snippet: 'Concentric geological dome in Mauritania.',
        },
        {
          title: 'Wikipedia - Richat Structure',
          url: 'https://en.wikipedia.org/wiki/Richat_Structure',
        },
      ],
    },
    {
      type: 'text',
      text: 'The Richat Structure is an eroded geological dome.',
      annotations: [
        {
          type: 'url_citation',
          url: 'https://earthobservatory.nasa.gov/images/richat',
          title: 'NASA Earth Observatory - Richat Structure',
        },
        {
          type: 'url_citation',
          url: 'https://pubs.usgs.gov/richat-survey',
          title: 'USGS Survey',
        },
      ],
    },
  ];

  const { citations, searchQueries } = extractInteractionCitations(sampleOutputs);
  assert.equal(citations.length, 3);
  assert.equal(citations[0].url, 'https://earthobservatory.nasa.gov/images/richat');
  assert.equal(citations[2].url, 'https://pubs.usgs.gov/richat-survey');
  assert.deepEqual(searchQueries, [
    'Richat Structure geology Mauritania',
    'Guelb er Richat USGS',
  ]);
  assert.equal(extractInteractionText(sampleOutputs), 'The Richat Structure is an eroded geological dome.');
});

test('parseSiteResearchReport extracts structured French & English sections and key findings', () => {
  const markdownFr = [
    '## Synthèse générale',
    'Le dôme du Richat présente une structure anticlinale érodée.',
    '',
    '## Contexte géologique & sols',
    'Quartzites protérozoïques et grès cambriens en auréoles concentriques.',
    '',
    '## Aléas & surveillance',
    'Faible sismicité mais forte érosion éolienne et stress hydrique désertique.',
    '',
    '## Points clés',
    '- Diamètre de 40 km visible depuis Sentinel-2',
    '- Intrusion alcaline crétacée et brèches hydrothermales',
  ].join('\n');

  const parsed = parseSiteResearchReport(markdownFr, 'Structure de Richat', 'fr');
  assert.match(parsed.summary, /anticlinale/);
  assert.match(parsed.geologicalSetting, /Quartzites/);
  assert.match(parsed.hazardsAndMonitoring, /érosion/);
  assert.equal(parsed.keyFindings.length, 2);
});
