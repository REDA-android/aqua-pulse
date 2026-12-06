import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGeeDatasetCategories,
  loadGeeDatasets,
  queryGeeDatasets,
  querySpectralIndices,
} from './catalogService.ts';
import { classifyGeeDatasetSupport } from './geeSupport.ts';

test('classifyGeeDatasetCategories classifies community GEE datasets across all 4 filter categories', () => {
  assert.ok(
    classifyGeeDatasetCategories({
      id: 'projects/sat-io/open-datasets/S1GBM/normalized_s1_backscatter_VV',
      title: 'Normalized Sentinel-1 Global Backscatter Model',
      provider: 'ESA',
      tags: ['Sentinel-1', 'Backscatter', 'SAR'],
    }).includes('optical-sar')
  );

  assert.ok(
    classifyGeeDatasetCategories({
      id: 'projects/sat-io/open-datasets/GRWL/water_mask_v01_01',
      title: 'Global River Width from Landsat (GRWL) Mask',
      provider: 'UNC',
      tags: ['GRWL', 'Hydrology', 'Rivers'],
    }).includes('water-soil')
  );

  assert.ok(
    classifyGeeDatasetCategories({
      id: 'projects/sat-io/open-datasets/gap-filled-lst/gf_day_1km',
      title: 'MODIS Gap filled Long-term Land Surface Temperature Daily Daytime',
      provider: 'sat-io',
      tags: ['Land Surface Temperature', 'LST', 'MODIS'],
    }).includes('climate-relief')
  );

  assert.ok(
    classifyGeeDatasetCategories({
      id: 'projects/sat-io/open-datasets/landcover/ESRI_Global-LULC_10m',
      title: 'ESRI Global Land Use Land Cover from Sentinel-2',
      provider: 'Esri',
      tags: ['landcover', 'landuse', 'lulc', '10m'],
    }).includes('landcover')
  );
});

test('classifyGeeDatasetSupport maps ESRI/IO 10m LULC community assets 1-to-1 to dynamic_world', () => {
  const esri = classifyGeeDatasetSupport(
    'projects/sat-io/open-datasets/landcover/ESRI_Global-LULC_10m',
    'image_collection'
  );
  assert.equal(esri.executable, true);
  assert.equal(esri.mode, 'dynamic_world');

  const esriTs = classifyGeeDatasetSupport(
    'projects/sat-io/open-datasets/landcover/ESRI_Global-LULC_10m_TS',
    'image_collection'
  );
  assert.equal(esriTs.executable, true);
  assert.equal(esriTs.mode, 'dynamic_world');
});

test('queryGeeDatasets returns large matching sets for all categories with Open-Cloud ranked first', async () => {
  const categories = ['optical-sar', 'water-soil', 'climate-relief', 'landcover'] as const;
  for (const cat of categories) {
    const res = await queryGeeDatasets('', 50, 0, cat);
    assert.ok(
      res.total_matched > 50,
      `Expected > 50 matching GEE datasets for ${cat}, got ${res.total_matched}`
    );
    assert.ok(res.items.length > 0);
    assert.equal(
      res.items[0]?.executable,
      true,
      `First item in ${cat} should be an executable Open-Cloud dataset`
    );
  }

  const execOnly = await queryGeeDatasets('', 50, 0, 'executable');
  assert.ok(execOnly.total_matched >= 16);
  assert.ok(execOnly.items.every((item) => item.executable));

  const all = await loadGeeDatasets();
  assert.ok(all.length > 4000);
});

test('querySpectralIndices returns all 273 computable indices when limit >= 300', async () => {
  const res = await querySpectralIndices('', 'all', 400, 0, true);
  assert.equal(res.total_computable, res.items.length);
  assert.ok(res.items.length >= 270);
  assert.ok(res.items.some((i) => i.short_name === 'NDVI'));
  assert.ok(res.items.some((i) => i.short_name === 'S2REP'));
  assert.ok(res.items.some((i) => i.short_name === 'DPDD'));
  assert.ok(res.items.some((i) => i.short_name === 'CSIT'));
});
