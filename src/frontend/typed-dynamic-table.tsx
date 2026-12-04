import React from 'react';
import { DynamicTable } from '@forge/react';

export interface SimpleDynamicTableCell {
  key: string;
  content: React.ReactElement | string;
}

export interface SimpleDynamicTableRow {
  key: string;
  isHighlighted?: boolean;
  cells: SimpleDynamicTableCell[];
}

export interface SimpleDynamicTableProps {
  label?: string;
  caption?: string;
  head: { cells: SimpleDynamicTableCell[] };
  rows: SimpleDynamicTableRow[];
  rowsPerPage?: number;
}

/**
 * Wraps @forge/react DynamicTable with accurate optional props.
 * `@atlaskit/forge-react-types` declares `Pick<StatefulProps, ...>` where transitive
 * `@atlaskit/dynamic-table/types` is not installed directly, causing TypeScript to mark
 * optional DynamicTable props as required unless narrowed cleanly here.
 */
export const TypedDynamicTable = (props: SimpleDynamicTableProps): React.ReactElement => {
  const Component = DynamicTable as unknown as React.ComponentType<SimpleDynamicTableProps>;
  return <Component {...props} />;
};
