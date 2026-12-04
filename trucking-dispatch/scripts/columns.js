// Columns pulled from the FMCSA Company Census File (dataset az4n-8mr2).
// The full file has 147 columns; v1 only needs these. Run fetch with
// --all-columns to pull everything.
export const CARGO_COLUMNS = [
  'crgo_genfreight', 'crgo_household', 'crgo_metalsheet', 'crgo_motoveh',
  'crgo_drivetow', 'crgo_logpole', 'crgo_bldgmat', 'crgo_mobilehome',
  'crgo_machlrg', 'crgo_produce', 'crgo_liqgas', 'crgo_intermodal',
  'crgo_oilfield', 'crgo_livestock', 'crgo_grainfeed', 'crgo_coalcoke',
  'crgo_meat', 'crgo_garbage', 'crgo_usmail', 'crgo_chem', 'crgo_drybulk',
  'crgo_coldfood', 'crgo_beverages', 'crgo_paperprod', 'crgo_utility',
  'crgo_farmsupp', 'crgo_construct', 'crgo_waterwell', 'crgo_cargoothr',
  'crgo_cargoothr_desc',
];

export const CARGO_LABELS = {
  crgo_genfreight: 'General freight', crgo_household: 'Household goods',
  crgo_metalsheet: 'Metal / sheets / coils', crgo_motoveh: 'Motor vehicles',
  crgo_drivetow: 'Driveaway / towaway', crgo_logpole: 'Logs / poles / lumber',
  crgo_bldgmat: 'Building materials', crgo_mobilehome: 'Mobile homes',
  crgo_machlrg: 'Machinery / large objects', crgo_produce: 'Fresh produce',
  crgo_liqgas: 'Liquids / gases', crgo_intermodal: 'Intermodal containers',
  crgo_oilfield: 'Oilfield equipment', crgo_livestock: 'Livestock',
  crgo_grainfeed: 'Grain / feed / hay', crgo_coalcoke: 'Coal / coke',
  crgo_meat: 'Meat', crgo_garbage: 'Garbage / refuse', crgo_usmail: 'US mail',
  crgo_chem: 'Chemicals', crgo_drybulk: 'Dry bulk', crgo_coldfood: 'Refrigerated food',
  crgo_beverages: 'Beverages', crgo_paperprod: 'Paper products', crgo_utility: 'Utilities',
  crgo_farmsupp: 'Agricultural / farm supplies', crgo_construct: 'Construction',
  crgo_waterwell: 'Water well', crgo_cargoothr: 'Other',
};

export const COLUMNS = [
  'dot_number', 'legal_name', 'dba_name', 'status_code', 'carrier_operation',
  'carship', 'classdef', 'business_org_desc',
  'docket1prefix', 'docket1', 'docket1_status_code',
  'docket2prefix', 'docket2', 'docket2_status_code',
  'docket3prefix', 'docket3', 'docket3_status_code',
  'phone', 'cell_phone', 'fax', 'company_officer_1', 'company_officer_2',
  'phy_street', 'phy_city', 'phy_state', 'phy_zip', 'phy_country',
  'carrier_mailing_street', 'carrier_mailing_city', 'carrier_mailing_state', 'carrier_mailing_zip',
  'power_units', 'truck_units', 'total_drivers', 'total_cdl', 'fleetsize',
  'hm_ind', 'safety_rating', 'safety_rating_date', 'mcs150_date', 'add_date',
  ...CARGO_COLUMNS,
];
