// ─────────────────────────────────────────────────────────────────────────────
// ✏️  CONFIGURATION — change CLIENT_ID here and it updates everywhere
// ─────────────────────────────────────────────────────────────────────────────
const CONFIG = {
  DATABRICKS_HOST   : 'https://dbc-b3e2823d-6d7a.cloud.databricks.com',
  WAREHOUSE_ID      : '97dbb31eee7ddde6',
  DBX_TOKEN         : PropertiesService.getScriptProperties().getProperty('DBX_TOKEN') || 'YOUR_DATABRICKS_TOKEN_HERE',
  BQ_BILLING_PROJECT: 'dsa-sh-bq-run',              // project you have job-create rights on

};

// ─────────────────────────────────────────────────────────────────────────────
// SETUP — run once to create the Controls tab with client dropdown + button
// ─────────────────────────────────────────────────────────────────────────────
// ── Run this ONCE to create the Controls UI (fast — no Databricks query) ────
function setupClientDropdown() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // Seed a small starter list — user can refresh for the full list
  const clientList = ['abinbev-ca', 'bose-us', 'danone-mx', 'mondelez-mx'];

  // Create or clear the Controls sheet
  let ctrl = ss.getSheetByName('Controls');
  if (!ctrl) ctrl = ss.insertSheet('Controls', 0);
  ctrl.clearContents();
  ctrl.clearFormats();
  ctrl.clearNotes();

  // Column widths
  ctrl.setColumnWidth(1, 160);  // A: label
  ctrl.setColumnWidth(2, 260);  // B: dropdown
  ctrl.setColumnWidth(3, 30);   // C: spacer
  ctrl.setColumnWidth(4, 180);  // D: run label
  ctrl.setColumnWidth(5, 50);   // E: checkbox
  ctrl.setRowHeight(1, 40);
  ctrl.setRowHeight(2, 40);
  ctrl.setRowHeight(3, 10);
  ctrl.setRowHeight(4, 30);

  // Row 1: title bar
  ctrl.getRange('A1:E1').merge()
      .setValue('  Brand-Wise Tagging UAT')
      .setBackground('#1a1a2e')
      .setFontColor('#ffffff')
      .setFontSize(14)
      .setFontWeight('bold')
      .setVerticalAlignment('middle');

  // Row 2: label | dropdown | spacer | run label | checkbox
  ctrl.getRange('A2')
      .setValue('Select Client:')
      .setFontWeight('bold')
      .setFontSize(11)
      .setHorizontalAlignment('right')
      .setVerticalAlignment('middle');

  // Dropdown cell
  ctrl.getRange('B2')
      .setValue(clientList[0])
      .setBackground('#f0f4ff')
      .setFontSize(11)
      .setVerticalAlignment('middle')
      .setHorizontalAlignment('left')
      .setBorder(true, true, true, true, false, false, '#4a86e8', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);

  // Write client list to a hidden sheet (avoids 500-item limit of requireValueInList)
  let listSheet = ss.getSheetByName('_ClientList');
  if (!listSheet) {
    listSheet = ss.insertSheet('_ClientList');
    listSheet.hideSheet();
  }
  listSheet.clearContents();
  listSheet.getRange(1, 1, clientList.length, 1)
           .setValues(clientList.map(c => [c]));

  // Data validation using range — no item limit
  const listRange = listSheet.getRange(1, 1, clientList.length, 1);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(listRange, true)
    .setAllowInvalid(false)
    .setHelpText('Select a client to run the UAT query')
    .build();
  ctrl.getRange('B2').setDataValidation(rule);

  // Run label in D2
  ctrl.getRange('D2')
      .setValue('✅  Check box to Run →')
      .setFontWeight('bold')
      .setFontSize(11)
      .setFontColor('#34a853')
      .setHorizontalAlignment('right')
      .setVerticalAlignment('middle');

  // Checkbox in E2 — this is the actual trigger
  ctrl.getRange('E2')
      .insertCheckboxes()
      .setBackground('#e6f4ea')
      .setBorder(true, true, true, true, false, false, '#34a853', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);

  ctrl.getRange('E2').setNote('Check this box to run the query for the selected client');

  // Row 4: status bar
  ctrl.getRange('A4')
      .setValue('Status:')
      .setFontWeight('bold')
      .setFontSize(10)
      .setVerticalAlignment('middle');

  ctrl.getRange('B4:E4').merge()
      .setValue('Ready — select a client and check the box to run')
      .setFontColor('#666666')
      .setFontStyle('italic')
      .setFontSize(10)
      .setVerticalAlignment('middle');

  // Row 5: Refresh client list row
  ctrl.getRange('A5').setValue('Refresh Clients:').setFontWeight('bold').setFontSize(10)
      .setHorizontalAlignment('right').setVerticalAlignment('middle');
  ctrl.getRange('B5').setValue('Check box to reload full client list from Databricks')
      .setFontColor('#666666').setFontStyle('italic').setFontSize(10).setVerticalAlignment('middle');
  ctrl.getRange('B5:D5').merge();
  ctrl.getRange('E5').insertCheckboxes()
      .setBackground('#fff2cc')
      .setBorder(true, true, true, true, false, false, '#e6b800', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  ctrl.setRowHeight(5, 30);

  // Install onEdit trigger if not already present
  const triggers = ScriptApp.getProjectTriggers();
  const alreadyInstalled = triggers.some(t => t.getHandlerFunction() === 'onEditTrigger');
  if (!alreadyInstalled) {
    ScriptApp.newTrigger('onEditTrigger')
      .forSpreadsheet(ss)
      .onEdit()
      .create();
  }

  ctrl.activate();
  ss.toast('Setup complete! Type a client ID in B2 or check E5 to load the full list.', 'Setup ✓', 6);
}

// ── Refresh full client list from Databricks (run on demand via E5 checkbox) ─
function refreshClientList() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.toast('Loading full client list from Databricks…', 'Refresh', -1);

  const clientQuery = `
    SELECT DISTINCT client_id
    FROM common_catalog.core.core_client_products
    WHERE client_id IS NOT NULL
    ORDER BY client_id
  `;

  const submitRes = UrlFetchApp.fetch(
    `${CONFIG.DATABRICKS_HOST}/api/2.0/sql/statements`,
    {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${CONFIG.DBX_TOKEN}`, 'Content-Type': 'application/json' },
      payload: JSON.stringify({
        statement: clientQuery, warehouse_id: CONFIG.WAREHOUSE_ID,
        wait_timeout: '50s', format: 'JSON_ARRAY'
      }),
      muteHttpExceptions: true
    }
  );

  let result = JSON.parse(submitRes.getContentText());
  const stmtId = result.statement_id;

  if (stmtId) {
    for (let i = 0; i < 40; i++) {
      const state = result.status && result.status.state;
      if (state === 'SUCCEEDED') break;
      if (state === 'FAILED' || state === 'CANCELED') {
        ss.toast('Failed to load client list.', 'Error', 5); return;
      }
      ss.toast(`Loading clients… (${i + 1})`, 'Refresh', -1);
      Utilities.sleep(5000);
      result = JSON.parse(UrlFetchApp.fetch(
        `${CONFIG.DATABRICKS_HOST}/api/2.0/sql/statements/${stmtId}`,
        { method: 'GET', headers: { 'Authorization': `Bearer ${CONFIG.DBX_TOKEN}` }, muteHttpExceptions: true }
      ).getContentText());
    }
  }

  const clientList = (result.result && result.result.data_array)
    ? result.result.data_array.map(r => r[0]).filter(Boolean)
    : [];

  if (clientList.length === 0) {
    ss.toast('No clients returned. Check token/warehouse.', 'Error', 5); return;
  }

  // Update _ClientList sheet
  let listSheet = ss.getSheetByName('_ClientList');
  if (!listSheet) { listSheet = ss.insertSheet('_ClientList'); listSheet.hideSheet(); }
  listSheet.clearContents();
  listSheet.getRange(1, 1, clientList.length, 1).setValues(clientList.map(c => [c]));

  // Re-apply data validation on B2
  const ctrl = ss.getSheetByName('Controls');
  if (ctrl) {
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInRange(listSheet.getRange(1, 1, clientList.length, 1), true)
      .setAllowInvalid(false)
      .setHelpText('Select a client')
      .build();
    ctrl.getRange('B2').setDataValidation(rule);
  }

  ss.toast(`${clientList.length} clients loaded! Click B2 dropdown to select.`, 'Done ✓', 6);
}

// ─────────────────────────────────────────────────────────────────────────────
// ONEDIT TRIGGER — detects RUN button click on Controls sheet
// ─────────────────────────────────────────────────────────────────────────────
function onEditTrigger(e) {
  const sheet = e.range.getSheet();
  if (sheet.getName() !== 'Controls') return;
  if (e.value !== 'TRUE') return;

  const cell = e.range.getA1Notation();

  if (cell === 'E2') {
    sheet.getRange('E2').setValue(false);
    runBrandWiseTaggingUAT();
  } else if (cell === 'E5') {
    sheet.getRange('E5').setValue(false);
    refreshClientList();
  }
}

// Helper — reads selected client from Controls sheet
function getSelectedClient() {
  const ctrl = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Controls');
  if (!ctrl) {
    SpreadsheetApp.getActiveSpreadsheet().toast(
      'Controls sheet not found. Please run setupClientDropdown() first.',
      'Setup Required', 8
    );
    throw new Error('Controls sheet missing — run setupClientDropdown() first.');
  }
  const val = ctrl.getRange('B2').getValue();
  if (!val) {
    SpreadsheetApp.getActiveSpreadsheet().toast(
      'No client selected. Please pick a client from the dropdown in B2.',
      'Select a Client', 5
    );
    throw new Error('No client selected in Controls sheet B2.');
  }
  return String(val).trim();
}

// Helper — updates status message on Controls sheet
function setStatus(msg) {
  try {
    const ctrl = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Controls');
    if (ctrl) {
      ctrl.getRange('B4:E4').merge().setValue(msg).setFontStyle('normal').setFontColor('#1a1a2e');
    }
  } catch(e) {}
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ENTRY POINT
// ─────────────────────────────────────────────────────────────────────────────
function runBrandWiseTaggingUAT() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const clientId = getSelectedClient();

  setStatus(`Running query for ${clientId}…`);
  ss.toast(`Step 1/4 — Running Databricks query for ${clientId}…`, 'Brand-Wise UAT', -1);

  // ── STEP 1: Databricks ────────────────────────────────────────────────────
  const dbxResult = queryDatabricks(clientId);
  if (!dbxResult) {
    ss.toast('Databricks query failed — check Execution Log.', 'Error');
    return;
  }
  const { columns, rows } = dbxResult;

  // Column index helpers
  const col = name => columns.indexOf(name);
  const PRODUCT_ID_IDX         = col('product_id');
  const RETAILER_IDX           = col('retailer');
  const TAX_BASE_IDX           = col('taxonomy_base_status');

  ss.toast(`Step 2/4 — Got ${rows.length} rows. Finding missing taxonomy base products…`, 'Brand-Wise UAT', -1);

  // ── STEP 2: Products missing taxonomy base ────────────────────────────────
  const missingProductIds = [...new Set(
    rows
      .filter(r => r[TAX_BASE_IDX] === 'Missing')
      .map(r => r[PRODUCT_ID_IDX])
  )];

  Logger.log(`Products missing taxonomy base: ${missingProductIds.length}`);

  // ── STEP 3: Get latest seedId per product from BQ sku_detail_v2 ──────────
  const seedIdMap = {};   // productId → array of unique seedIds (last 60 days)

  if (missingProductIds.length > 0) {
    ss.toast(`Step 3/4 — Querying BigQuery for seed IDs (last 60 days) for ${missingProductIds.length} products…`, 'Brand-Wise UAT', -1);
    setStatus(`Step 3/4 — Fetching seed IDs from BigQuery…`);

    const productList = missingProductIds.map(id => `'${id}'`).join(', ');
    const seedQuery = `
      SELECT
        s.extract.productNo  AS productNo,
        s.metadata.seedId    AS seedId
      FROM \`efundamentals-data.efundamentals.sku_detail_v2\` AS s
      WHERE s.extract.productNo IN (${productList})
        AND s.metadata.seedId IS NOT NULL
        AND s.timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 60 DAY)
      GROUP BY 1, 2
    `;

    const seedResult = bqQuery(seedQuery);
    if (seedResult && seedResult.rows) {
      seedResult.rows.forEach(row => {
        const productNo = row.f[0].v;
        const seedId    = row.f[1].v;
        if (!seedId) return;
        if (!seedIdMap[productNo]) seedIdMap[productNo] = [];
        if (!seedIdMap[productNo].includes(seedId)) seedIdMap[productNo].push(seedId);
      });
    }
  }

  // ── STEP 4: Check client_seed_mapping — Present if ANY seedId matches ─────
  const matchedSeedIds = new Set();  // seedIds confirmed present in client_seed_mapping

  const allSeedIds = [...new Set(Object.values(seedIdMap).flat().filter(s => s))];

  if (allSeedIds.length > 0) {
    ss.toast(`Step 4/4 — Checking ${allSeedIds.length} unique seed IDs in client_seed_mapping…`, 'Brand-Wise UAT', -1);

    const seedList = allSeedIds.map(id => `'${id}'`).join(', ');
    const mappingQuery = `
      SELECT DISTINCT seed_id
      FROM \`efundamentals-data.efundamentals.client_seed_mapping\`
      WHERE client_id = '${clientId}'
        AND seed_id IN (${seedList})
    `;

    const mappingResult = bqQuery(mappingQuery);
    if (mappingResult && mappingResult.rows) {
      mappingResult.rows.forEach(row => matchedSeedIds.add(row.f[0].v));
    }
  }

  // ── STEP 5: Write to sheet ─────────────────────────────────────────────────
  const sheetName = `UAT — ${clientId}`;
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) sheet = ss.insertSheet(sheetName);
  sheet.clearContents();
  sheet.clearFormats();

  // Add client_id as first column in JS (more reliable than SQL literal)
  const outputColumns = ['client_id', ...columns, 'seed_id', 'client_seed_mapping'];

  // Force product_id column to plain text BEFORE writing to prevent leading zero stripping
  const productIdColNum = PRODUCT_ID_IDX + 2; // +2 because client_id is now first
  sheet.getRange(1, productIdColNum, sheet.getMaxRows(), 1)
       .setNumberFormat('@STRING@');

  sheet.getRange(1, 1, 1, outputColumns.length).setValues([outputColumns])
       .setFontWeight('bold')
       .setBackground('#4a86e8')
       .setFontColor('#ffffff');

  if (rows.length > 0) {
    const outputRows = rows.map(row => {
      const productId = row[PRODUCT_ID_IDX];
      const isMissingTaxBase = row[TAX_BASE_IDX] === 'Missing';

      let seedId       = '';
      let mappingLabel = 'N/A';

      if (isMissingTaxBase) {
        const seedIds = seedIdMap[productId] || [];
        if (seedIds.length === 0) {
          seedId       = 'Not Found in SKU Detail (last 60 days)';  // timestamp-based filter
          mappingLabel = 'Cannot Check — No Seed ID';
        } else {
          seedId = seedIds.join(', ');  // all unique seedIds comma-separated
          // Present if ANY of the seedIds matched in client_seed_mapping
          const anyMatch = seedIds.some(id => matchedSeedIds.has(id));
          mappingLabel = anyMatch ? 'Present' : 'Missing';
        }
      }

      // Force product_id to string to preserve leading zeros
      const safeRow = [...row];
      safeRow[PRODUCT_ID_IDX] = String(productId);

      // Prepend clientId as first column
      return [clientId, ...safeRow, seedId, mappingLabel];
    });

    sheet.getRange(2, 1, outputRows.length, outputColumns.length).setValues(outputRows);

    // Colour-code the client_seed_mapping column
    const mappingColNum = outputColumns.length;
    for (let i = 0; i < outputRows.length; i++) {
      const val  = outputRows[i][mappingColNum - 1];
      const cell = sheet.getRange(i + 2, mappingColNum);
      if      (val === 'Present')  cell.setBackground('#c6efce');
      else if (val === 'Missing')  cell.setBackground('#ffc7ce');
      else                         cell.setBackground('#fff2cc');
    }

    // Colour-code taxonomy_base_status column (+2 because client_id is prepended)
    const taxBaseColNum = TAX_BASE_IDX + 2;
    for (let i = 0; i < outputRows.length; i++) {
      const val  = outputRows[i][TAX_BASE_IDX + 1]; // +1 offset in outputRows for client_id
      const cell = sheet.getRange(i + 2, taxBaseColNum);
      if      (val === 'Present') cell.setBackground('#c6efce');
      else if (val === 'Missing') cell.setBackground('#ffc7ce');
    }
  }

  sheet.autoResizeColumns(1, outputColumns.length);
  sheet.activate();

  const doneMsg = `Done! ${rows.length} rows for ${clientId}. ` +
    `${missingProductIds.length} missing taxonomy base. ` +
    `${allSeedIds.length} seed IDs checked.`;
  ss.toast(doneMsg, 'Brand-Wise UAT ✓', 10);
  setStatus(doneMsg);
}

// ─────────────────────────────────────────────────────────────────────────────
// DATABRICKS HELPER
// ─────────────────────────────────────────────────────────────────────────────
function queryDatabricks(clientId) {
  clientId = clientId || getSelectedClient();
  const yesterday = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  })();

  const sql = `
    WITH client_journeys AS (
        SELECT term
        FROM client_catalog.client_settings.search_terms
        WHERE client_id = (
            SELECT id FROM client_catalog.client_settings.clients WHERE slug = '${clientId}'
        )
    ),
    top_brands AS (
        SELECT bb.name, b.mybrand
        FROM client_catalog.client_settings.clients c
        INNER JOIN client_catalog.client_settings.brands b ON c.id = b.client_id
        INNER JOIN client_catalog.client_settings.buffered_brands bb ON b.buffered_id = bb.id
        WHERE c.slug = '${clientId}'
    ),
    agg_top_brands AS (
        SELECT ARRAY_AGG(DISTINCT tb.name) AS terms FROM top_brands tb
    ),
    search_metadata AS (
        SELECT brand, client_brand, key_competitor_brand, join_key
        FROM common_catalog.core.core_client_listing_metadata
        WHERE client_id = '${clientId}'
    ),
    search_results AS (
        SELECT
            (SELECT t.term
             FROM (SELECT explode(terms) AS term FROM agg_top_brands) t
             WHERE UPPER(s.product_name) RLIKE CONCAT('\\\\b', UPPER(t.term), '\\\\b')
             LIMIT 1) AS top_brand_searched,
            s.date, s.retailer, s.journey AS search_term, s.rank,
            s.product_id, s.product_name, s.group_id,
            m.brand, m.client_brand, m.key_competitor_brand
        FROM common_catalog.core.core_daily_sku_search s
        LEFT JOIN search_metadata m ON s.join_key = m.join_key
        CROSS JOIN agg_top_brands
        WHERE s.date BETWEEN '${yesterday}' AND '${yesterday}'
          AND s.retailer IN (
              SELECT DISTINCT retailer FROM common_catalog.core.core_client_products
              WHERE client_product IS TRUE AND client_id = '${clientId}'
          )
          AND s.journey IN (SELECT term FROM client_journeys)
          AND EXISTS (
              SELECT 1 FROM (SELECT explode(terms) AS term FROM agg_top_brands) t
              WHERE UPPER(s.product_name) RLIKE CONCAT('\\\\b', UPPER(t.term), '\\\\b')
          )
    ),
    untagged_products AS (
        SELECT * EXCEPT(mybrand, name, client_brand, key_competitor_brand),
            CASE mybrand WHEN 0 THEN FALSE WHEN 1 THEN TRUE END AS client_brand
        FROM search_results sr
        LEFT JOIN top_brands tb ON sr.top_brand_searched = tb.name
        WHERE client_brand IS NOT TRUE AND key_competitor_brand IS NOT TRUE
    ),
    latest_detail AS (
        SELECT extract.productNo AS product_id, extract.name, timestamp,
            ROW_NUMBER() OVER (PARTITION BY extract.productNo ORDER BY _insertTimestamp DESC) AS rn
        FROM common_view_catalog.efundamentals.sku_detail_v2
        WHERE extract.productNo IN (SELECT product_id FROM untagged_products)
        AND DATE(timestamp) >= DATE_SUB(CURRENT_DATE(), 60)
    ),
    latest_gather AS (
        SELECT task.params.productNo AS product_id, success, timestamp,
            ROW_NUMBER() OVER (PARTITION BY task.params.productNo ORDER BY timestamp DESC) AS rn
        FROM common_catalog.audit.task_audit
        WHERE service = 'gather'
          AND task.params.productNo IN (SELECT product_id FROM untagged_products)
    ),
    taxonomy_base AS (
        SELECT DISTINCT product_id FROM common_catalog.sku_tagging.sku_taxonomy_base_table
        WHERE client_id = '${clientId}'
          AND product_id IN (SELECT product_id FROM untagged_products)
    ),
    taxonomy_flag AS (
        SELECT DISTINCT product_id, customer_brand_flag
        FROM common_catalog.sku_tagging.sku_taxonomy_status_flag_table
        WHERE client_id = '${clientId}'
          AND product_id IN (SELECT product_id FROM untagged_products)
    ),
    core_client AS (
        SELECT DISTINCT product_id, retailer FROM common_catalog.core.core_client_products
        WHERE client_id = '${clientId}'
          AND product_id IN (SELECT product_id FROM untagged_products)
    )
    SELECT
        u.top_brand_searched, u.date, u.retailer, u.search_term, u.rank,
        u.product_id, u.product_name, u.group_id, u.brand, u.client_brand,
        CASE WHEN ld.product_id IS NOT NULL THEN 'Present' ELSE 'Missing' END AS sku_detail_status,
        CASE WHEN bt.product_id IS NOT NULL THEN 'Present' ELSE 'Missing' END AS taxonomy_base_status,
        CASE WHEN sf.product_id IS NOT NULL THEN 'Present' ELSE 'Missing' END AS taxonomy_flag_status,
        CASE WHEN cp.product_id IS NOT NULL THEN 'Present' ELSE 'Missing' END AS core_client_product_status,
        CASE WHEN lg.product_id IS NOT NULL THEN 'Present' ELSE 'Missing' END AS gather_status,
        lg.success AS gather_success,
        ld.timestamp AS sku_detail_timestamp,
        lg.timestamp AS gather_timestamp,
        CASE
            WHEN bt.product_id IS NOT NULL AND sf.product_id IS NOT NULL AND cp.product_id IS NULL
                THEN 'Missing Core Client Product'
            WHEN ld.product_id IS NULL  THEN 'Missing SKU Detail'
            WHEN bt.product_id IS NULL  THEN 'Missing Taxonomy Base'
            WHEN sf.product_id IS NULL  THEN 'Missing Taxonomy Flag'
            WHEN cp.product_id IS NULL  THEN 'Missing Core Client Product'
            WHEN lg.product_id IS NULL  THEN 'Gather Not Triggered'
            WHEN lg.success = FALSE     THEN 'Gather Failed'
            ELSE 'Needs Investigation'
        END AS stuck_stage
    FROM untagged_products u
    LEFT JOIN (SELECT * FROM latest_detail WHERE rn = 1) ld ON u.product_id = ld.product_id
    LEFT JOIN taxonomy_base bt  ON u.product_id = bt.product_id
    LEFT JOIN taxonomy_flag sf  ON u.product_id = sf.product_id
    LEFT JOIN core_client cp    ON u.product_id = cp.product_id AND cp.retailer = u.retailer
    LEFT JOIN (SELECT * FROM latest_gather WHERE rn = 1) lg ON u.product_id = lg.product_id
    QUALIFY ROW_NUMBER() OVER (
        PARTITION BY '${clientId}', u.retailer, u.product_id
        ORDER BY u.rank ASC
    ) = 1
    ORDER BY stuck_stage, u.rank, u.product_id
  `;

  // Submit the statement
  const submitResponse = UrlFetchApp.fetch(
    `${CONFIG.DATABRICKS_HOST}/api/2.0/sql/statements`,
    {
      method: 'POST',
      headers: {
        'Authorization' : `Bearer ${CONFIG.DBX_TOKEN}`,
        'Content-Type'  : 'application/json'
      },
      payload: JSON.stringify({
        statement   : sql,
        warehouse_id: CONFIG.WAREHOUSE_ID,
        wait_timeout: '50s',
        format      : 'JSON_ARRAY'
      }),
      muteHttpExceptions: true
    }
  );

  let result = JSON.parse(submitResponse.getContentText());
  const statementId = result.statement_id;

  if (!statementId) {
    Logger.log('Databricks submit error: ' + JSON.stringify(result));
    return null;
  }

  // Poll until SUCCEEDED or FAILED (max 10 minutes)
  const maxAttempts = 60;
  const pollIntervalMs = 10000; // 10 seconds

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const state = result.status && result.status.state;

    if (state === 'SUCCEEDED') break;

    if (state === 'FAILED' || state === 'CANCELED' || state === 'CLOSED') {
      Logger.log('Databricks query failed: ' + JSON.stringify(result.status));
      return null;
    }

    // Still PENDING or RUNNING — wait and poll
    Logger.log(`Attempt ${attempt + 1}: state = ${state}. Waiting...`);
    SpreadsheetApp.getActiveSpreadsheet().toast(
      `Query running… (attempt ${attempt + 1})`, 'Brand-Wise UAT', -1
    );
    Utilities.sleep(pollIntervalMs);

    const pollResponse = UrlFetchApp.fetch(
      `${CONFIG.DATABRICKS_HOST}/api/2.0/sql/statements/${statementId}`,
      {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${CONFIG.DBX_TOKEN}` },
        muteHttpExceptions: true
      }
    );
    result = JSON.parse(pollResponse.getContentText());
  }

  if (!result.result || !result.result.data_array) {
    Logger.log('Databricks no data: ' + JSON.stringify(result));
    return null;
  }

  return {
    columns: result.manifest.schema.columns.map(c => c.name),
    rows   : result.result.data_array || []
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// BIGQUERY HELPER  (uses Apps Script BigQuery service — must be enabled)
// ─────────────────────────────────────────────────────────────────────────────
function bqQuery(sql) {
  try {
    return BigQuery.Jobs.query(
      { query: sql, useLegacySql: false, timeoutMs: 30000 },
      CONFIG.BQ_BILLING_PROJECT
    );
  } catch (e) {
    Logger.log('BigQuery error: ' + e.toString());
    return null;
  }
}
