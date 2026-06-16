# DataBridge-Automated-Pipeline

### *Automated Pipeline Intelligence — Bridging Databricks & BigQuery*

> **Replacing hours of manual table-by-table investigation with a single checkbox click.**

---

## The Problem It Solves

### Before — Manual Investigation (The Old Way)

Every day, the data team would receive reports of products appearing in search results but not being tagged correctly in the system. To diagnose *why* a product was stuck, an engineer had to:

```
1. Open Databricks SQL Editor
2. Run a search results query → copy product IDs
3. Manually check sku_detail_v2 → "Is this product scraped?"
4. Manually check taxonomy_base_table → "Has it been seeded?"
5. Manually check taxonomy_flag_table → "Has it been flagged?"
6. Manually check core_client_products → "Is it onboarded as a client product?"
7. Manually check task_audit → "Was gather triggered? Did it succeed?"
8. Open BigQuery → check sku_detail_v2 for seed_id
9. Open BigQuery → check client_seed_mapping → "Is the seed mapped to this client?"
10. Repeat steps 2–9 for every single product ID
11. Write up findings → assign to the right team manually
```

This process took **hours per client per day**, was error-prone, and required deep knowledge of the full data pipeline just to answer a simple question: *"Where exactly is this product stuck?"*

---

### After — Automated Diagnostic (This Tool)

```
1. Open Google Sheets → Controls tab
2. Select client from dropdown
3. Check the checkbox
4. ☕ Wait ~2–3 minutes
5. Read the results
```

The tool runs all 9 steps automatically, cross-references 6 tables across Databricks and BigQuery, and delivers a single row per product telling you exactly where it's stuck and which team needs to act.

---

## How the Data Pipeline Works

Understanding the tool requires understanding the pipeline every product must travel through:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        PRODUCT TAGGING PIPELINE                             │
└─────────────────────────────────────────────────────────────────────────────┘

  [Retailer Website]
        │
        ▼
  core_daily_sku_search          ← Product appears in search results
  (Databricks)                      Captured daily by retailer crawlers
        │
        ▼
  sku_detail_v2                  ← SKU scraper fetches full product details
  (Databricks + BigQuery)           name, images, description, seedId assigned
        │
        ▼
  sku_taxonomy_base_table        ← Product enters the tagging pipeline
  (Databricks)                      Seed ID links product to a category universe
        │
        ▼
  sku_taxonomy_status_flag_table ← Product is flagged (client brand / competitor)
  (Databricks)                      Determines ownership and routing
        │
        ▼
  core_client_products           ← Product is onboarded to the client account
  (Databricks)                      Required for client-facing visibility
        │
        ▼
  task_audit (gather)            ← Gather job triggered to enrich product data
  (Databricks)                      Final enrichment step before reporting
        │
        ▼
  client_seed_mapping            ← Seed ID validated against client's universe
  (BigQuery)                        Confirms the product belongs to this client
```

---

## What the Tool Checks — Step by Step

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  STEP 1 — DATABRICKS: Find Untagged Products                                 │
│                                                                              │
│  • Queries core_daily_sku_search for yesterday's search results              │
│  • Filters to the selected client's retailers and search journeys            │
│  • Matches only products containing the client's brand names                 │
│  • Excludes already-tagged client brand and competitor products              │
│  • Deduplicates by retailer × product_id (keeps lowest rank)                │
└──────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  STEP 2 — Cross-reference 4 Pipeline Tables                                  │
│                                                                              │
│  For each untagged product, checks:                                          │
│  ✓ sku_detail_v2           → Was the product scraped? (last 60 days)        │
│  ✓ sku_taxonomy_base_table → Is it in the tagging base?                     │
│  ✓ sku_taxonomy_flag_table → Has it been flagged?                           │
│  ✓ core_client_products    → Is it onboarded to this client?                │
│  ✓ task_audit (gather)     → Was gather triggered? Did it succeed?          │
└──────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  STEP 3 — BigQuery: Fetch Seed IDs                                           │
│                                                                              │
│  For products missing from taxonomy_base:                                    │
│  • Queries BigQuery sku_detail_v2 for all unique seedIds (last 60 days)     │
│  • Checks client_seed_mapping to see if ANY seedId is mapped to this client │
└──────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  STEP 4 — Generate stuck_stage Diagnosis                                     │
│                                                                              │
│  Each product gets a single verdict:                                         │
│  • Missing SKU Detail          → Scraper team to investigate                │
│  • Missing Taxonomy Base       → Seed mapping / taxonomy team               │
│  • Missing Taxonomy Flag       → Flagging pipeline issue                    │
│  • Missing Core Client Product → Client onboarding team                     │
│  • Gather Not Triggered        → Orchestration / scheduling team            │
│  • Gather Failed               → Gather service team                        │
│  • Needs Investigation         → Data engineering escalation                │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## Output Columns Explained

| Column | Source | What It Tells You |
|---|---|---|
| `client_id` | Config | Which client this row belongs to |
| `top_brand_searched` | Search results | Which brand matched this product |
| `date` | Search results | Date of the search observation |
| `retailer` | Search results | Which retailer the product was found on |
| `search_term` | Search results | The keyword that surfaced this product |
| `rank` | Search results | Position in search results |
| `product_id` | Search results | Retailer's product identifier |
| `product_name` | Search results | Product title as shown in search |
| `sku_detail_status` | `sku_detail_v2` | 🟢 Present / 🔴 Missing |
| `taxonomy_base_status` | `sku_taxonomy_base_table` | 🟢 Present / 🔴 Missing |
| `taxonomy_flag_status` | `sku_taxonomy_flag_table` | 🟢 Present / 🔴 Missing |
| `core_client_product_status` | `core_client_products` | 🟢 Present / 🔴 Missing |
| `gather_status` | `task_audit` | 🟢 Present / 🔴 Missing |
| `gather_success` | `task_audit` | `true` / `false` / `null` |
| `sku_detail_timestamp` | `sku_detail_v2` | When the product was last scraped |
| `gather_timestamp` | `task_audit` | When gather last ran |
| **`stuck_stage`** | Computed | **The root cause — which stage is blocking** |
| `seed_id` | BigQuery `sku_detail_v2` | All unique seed IDs found (comma-separated) |
| `client_seed_mapping` | BigQuery `client_seed_mapping` | 🟢 Present / 🔴 Missing / ⚠️ N/A |

---

## Stuck Stage → Team Routing

```
┌─────────────────────────────────┬──────────────────────────────────────────┐
│ stuck_stage                     │ Team to Action / Ticket Type             │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Missing SKU Detail              │ 🔧 Scraper / Data Collection Team        │
│                                 │    Ticket: "Product not scraped in 60d"  │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Missing Taxonomy Base           │ 🌱 Seed Mapping / Taxonomy Team          │
│                                 │    Ticket: "Seed not mapped to client"   │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Missing Taxonomy Flag           │ 🏷️  Flagging Pipeline Team               │
│                                 │    Ticket: "Flag table population issue" │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Missing Core Client Product     │ 🏢 Client Onboarding / Platform Team     │
│                                 │    Ticket: "Product not in client scope" │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Gather Not Triggered            │ ⏰ Orchestration / Scheduling Team       │
│                                 │    Ticket: "Gather job not triggered"    │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Gather Failed                   │ 🔥 Gather Service Team                   │
│                                 │    Ticket: "Gather job failed — retry"   │
├─────────────────────────────────┼──────────────────────────────────────────┤
│ Needs Investigation             │ 🔍 Data Engineering Escalation           │
│                                 │    Ticket: "Unclassified pipeline issue" │
└─────────────────────────────────┴──────────────────────────────────────────┘
```

---

## Auto-Ticket Creation (Next Step)

The output of this tool is structured specifically to enable **automatic ticket creation**. Each row has everything a ticketing system (Jira, Linear, etc.) needs:

```javascript
// Example: auto-create a Jira ticket for each stuck product
{
  summary  : `[${stuck_stage}] ${client_id} — ${product_id} on ${retailer}`,
  assignee : TEAM_ROUTING[stuck_stage],
  labels   : [client_id, stuck_stage, retailer],
  description: `
    Product: ${product_name}
    Product ID: ${product_id}
    Retailer: ${retailer}
    Last seen in search: ${date} at rank ${rank}
    SKU Detail: ${sku_detail_status} (${sku_detail_timestamp})
    Taxonomy Base: ${taxonomy_base_status}
    Taxonomy Flag: ${taxonomy_flag_status}
    Core Client: ${core_client_product_status}
    Gather: ${gather_status} (success: ${gather_success})
    Seed IDs: ${seed_id}
    Client Seed Mapping: ${client_seed_mapping}
  `
}
```

> A Jira/Linear Apps Script extension can be added to the Controls sheet as an additional trigger button — filtering by `stuck_stage` and creating bulk tickets for the respective team in one click.

---

## Setup

### Prerequisites
- Access to **Databricks** workspace (`dbc-b3e2823d-6d7a.cloud.databricks.com`)
- Access to **BigQuery** project (`efundamentals-data`)
- A Google Sheet with Apps Script enabled
- BigQuery API enabled in Apps Script Services

### Configuration

Open `DataBridge-Automated-Pipeline.gs` and update:

```javascript
const CONFIG = {
  DATABRICKS_HOST   : 'https://your-workspace.cloud.databricks.com',
  WAREHOUSE_ID      : 'your-warehouse-id',
  DBX_TOKEN         : 'your-databricks-token',
  BQ_BILLING_PROJECT: 'your-gcp-billing-project',
};
```

> **Security tip:** Store `DBX_TOKEN` in Apps Script → Project Settings → Script Properties instead of hardcoding it.

### First-Time Setup

1. Paste the full script into Apps Script (`Extensions → Apps Script`)
2. Enable **BigQuery API** under Services
3. Run **`setupClientDropdown()`** once — creates the Controls tab instantly
4. *(Optional)* Check **E5** to load the full client list from Databricks

### Running the Tool

1. Go to the **Controls** tab in your Google Sheet
2. Type or select a **client ID** in cell **B2**
3. **Check the checkbox in E2** → query runs automatically
4. Results appear in a new tab named **`UAT — <client_id>`**

---

## File Structure

```
DataBridge-Automated-Pipeline.gs     ← Main Apps Script (Google Sheets)
README.md                            ← This file
```

---

## Time Saved

| Task | Manual | Automated |
|---|---|---|
| Check 1 product across all tables | ~10 min | Instant |
| Full client diagnostic (50 products) | ~8 hours | ~3 minutes |
| Multi-client daily review (5 clients) | ~2 days | ~15 minutes |
| Identifying which team to escalate to | Requires pipeline knowledge | Automatic |

---

---

*DataBridge-Automated-Pipeline — built to replace manual pipeline investigation with structured, reproducible, automated diagnostics across Databricks and BigQuery.*
