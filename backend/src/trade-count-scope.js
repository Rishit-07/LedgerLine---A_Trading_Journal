// Count a reviewed copy once in aggregated trade views without deleting
// it or its notes. Reading the optional column as JSON also works before
// migration 087 or after rollback. Queries using this scope alias trades as t.
export const countedTrade = "(to_jsonb(t)->>'calendar_duplicate_of') IS NULL";
