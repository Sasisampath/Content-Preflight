import type { DocumentType, Page } from "../types";
import type { Statement } from "./model";
/**
 * Break a page into statements (sentences, list items, table rows), each with
 * the context needed to work out its scope. Offsets are positions in page.text.
 */
export declare function statementsOf(page: Page, type: DocumentType): Statement[];
