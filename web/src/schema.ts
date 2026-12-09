// ABOUTME: The graph's schema as Cypher: keys, indexes and the load statement for each label and type.
// ABOUTME: The worker runs these to build the store; the Cypher panel shows them to the viewer.

/** Each relationship type with the labels at its two ends. */
export const ENDS: Record<string, [string, string]> = {
  MEMBER_OF: ['Figure', 'Pantheon'],
  PARENT_OF: ['Figure', 'Figure'],
  SPOUSE_OF: ['Figure', 'Figure'],
  SAME_FIGURE_AS: ['Figure', 'Figure'],
  EMBODIES: ['Figure', 'Motif'],
  APPEARS_IN: ['Figure', 'Story'],
  HAS_MOTIF: ['Story', 'Motif'],
  TOLD_IN: ['Story', 'Culture'],
  OF_CULTURE: ['Pantheon', 'Culture'],
  IN: ['Culture', 'Continent'],
};

export const LABELS = ['Continent', 'Culture', 'Pantheon', 'Motif', 'Story', 'Figure', 'Meta'];

export const constraints = (): string[] =>
  LABELS.map((l) => `CREATE CONSTRAINT ${l.toLowerCase()}_key IF NOT EXISTS ` +
    `FOR (n:${l}) REQUIRE n.key IS UNIQUE`);

export const loadNodes = (label: string): string =>
  `UNWIND $rows AS row CREATE (n:${label}) SET n = row`;

export function loadRels(type: string): string {
  const [a, b] = ENDS[type];
  if (!a) throw new Error(`no ends known for ${type}`);
  return `UNWIND $rows AS row MATCH (a:${a} {key: row.s}), (b:${b} {key: row.e}) ` +
    `CREATE (a)-[r:${type}]->(b) SET r = row {.*, s: null, e: null}`;
}

export const FULLTEXT =
  'CREATE FULLTEXT INDEX figure_text IF NOT EXISTS FOR (f:Figure) ON EACH [f.name, f.description] ' +
  "OPTIONS {indexConfig: {`fulltext.analyzer`: 'standard-folding'}}";
