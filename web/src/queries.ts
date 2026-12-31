// ABOUTME: Every Cypher statement the explorer runs against Relate in the browser, one per view.
// ABOUTME: Kept apart from the UI so the Cypher panel can show exactly what drew the screen.
import { FAMILY_LIMIT } from './layout.ts';

export const ATLAS_FIGURES = `MATCH (f:Figure)
RETURN f.key AS key, f.name AS name, f.kind AS kind, f.home AS home,
       f.sitelinks AS fame, f.x AS x, f.y AS y`;

export const ATLAS_PANTHEONS = `MATCH (p:Pantheon)-[:OF_CULTURE]->(c:Culture)-[:IN]->(k:Continent)
RETURN p.key AS key, p.name AS name, k.key AS continent, k.name AS continentName,
       c.place AS place, p.x AS x, p.y AS y, p.r AS r, p.art AS art, p.members AS members`;

export const ATLAS_CULTURES_ONLY = `MATCH (c:Culture)-[:IN]->(k:Continent)
WHERE c.x IS NOT NULL AND NOT EXISTS { (:Pantheon)-[:OF_CULTURE]->(c) }
RETURN c.key AS key, c.name AS name, k.key AS continent, c.x AS x, c.y AS y, c.r AS r`;

export const ATLAS_PAIRS = `MATCH (a:Figure)-[r:SAME_FIGURE_AS]-(b:Figure)
WHERE r.cross AND a.home < b.home
RETURN a.home AS s, b.home AS e, count(r) AS shared
ORDER BY shared DESC, s, e`;

// A pantheon's family core: members with family inside the pantheon first, the best known first, as many as
// the family layout keeps readable, each with the children and consorts it has among them.
export const PANTHEON_FAMILY = `MATCH (p:Pantheon {key: $key})<-[:MEMBER_OF]-(f:Figure)
WITH p, f, EXISTS { (f)-[:PARENT_OF|SPOUSE_OF]-(:Figure)-[:MEMBER_OF]->(p) } AS kin
ORDER BY kin DESC, f.sitelinks DESC, f.name, f.key
LIMIT ${FAMILY_LIMIT}
WITH collect(f) AS core
UNWIND core AS f
RETURN f.key AS key, f.name AS name, f.sitelinks AS fame,
  [(f)-[:PARENT_OF]->(c:Figure) WHERE c IN core | c.key] AS children,
  [(f)-[:SPOUSE_OF]->(s:Figure) WHERE s IN core | s.key] AS consorts`;

export const FIGURE_CARD =`MATCH (f:Figure {key: $key})
RETURN f.key AS key, f.name AS name, f.kind AS kind, f.description AS description, f.home AS home,
  [(f)-[:MEMBER_OF]->(p:Pantheon) | p.name] AS pantheons,
  COLLECT { MATCH (p:Figure)-[:PARENT_OF]->(f) WITH DISTINCT p
    RETURN {key: p.key, name: p.name, description: p.description} ORDER BY p.name, p.key } AS parents,
  COLLECT { MATCH (f)-[:PARENT_OF]->(c:Figure) WITH DISTINCT c
    RETURN {key: c.key, name: c.name, description: c.description} ORDER BY c.name, c.key } AS children,
  COLLECT { MATCH (f)-[:SPOUSE_OF]-(s:Figure) WITH DISTINCT s
    RETURN {key: s.key, name: s.name, description: s.description} ORDER BY s.name, s.key } AS consorts,
  [(f)-[:SAME_FIGURE_AS]-(o:Figure) | {key: o.key, name: o.name, home: o.home}] AS elsewhere,
  [(f)-[:EMBODIES]->(m:Motif) | {key: m.key, name: m.name}] AS motifs,
  [(f)-[:APPEARS_IN]->(s:Story) | s.name] AS stories`;

export const SEARCH = `MATCH (f:Figure)
SEARCH f IN (FULLTEXT INDEX figure_text FOR $q LIMIT 400) SCORE AS score
WITH f ORDER BY toLower(f.name) STARTS WITH $prefix DESC, f.sitelinks DESC LIMIT 12
RETURN f.key AS key, f.name AS name, f.home AS home, f.description AS description`;

export const FAMILY_PATH = `MATCH p = SHORTEST 1
  (a:Figure {key: $from})-[:PARENT_OF|SPOUSE_OF|SAME_FIGURE_AS]-+(b:Figure {key: $to})
RETURN [n IN nodes(p) | {key: n.key, name: n.name, home: n.home}] AS figures,
       [r IN relationships(p) | type(r)] AS links`;

export const MOTIFS = `MATCH (m:Motif)
RETURN m.key AS key, m.name AS name, m.type AS type,
  COUNT { (:Figure)-[:EMBODIES]->(m) } + COUNT { (:Story)-[:HAS_MOTIF]->(m) } AS weight,
  COUNT { MATCH (f:Figure)-[:EMBODIES]->(m) RETURN DISTINCT f.home } AS cultures
ORDER BY weight DESC`;

export const ROLE_MOTIF = `MATCH (f:Figure)-[:EMBODIES]->(:Motif {key: $key})
RETURN f.key AS key, f.name AS name, f.home AS home, f.sitelinks AS fame
ORDER BY f.sitelinks DESC`;

export const STORY_MOTIF = `MATCH (s:Story)-[:HAS_MOTIF]->(:Motif {key: $key})
MATCH (s)-[:TOLD_IN]->(c:Culture)
RETURN s.key AS story, s.name AS name, c.key AS culture, c.name AS cultureName,
       [(f:Figure)-[:APPEARS_IN]->(s) | {key: f.key, name: f.name}] AS figures`;

export const BRIDGES = `MATCH (a:Figure)-[r:SAME_FIGURE_AS]->(b:Figure)
WHERE r.cross
WITH a, b, a.sitelinks + b.sitelinks AS fame
ORDER BY fame DESC
LIMIT 60
RETURN a.key AS a, a.name AS aName, a.home AS aHome,
       b.key AS b, b.name AS bName, b.home AS bHome`;

export const COUNTS = `MATCH (f:Figure) WITH count(f) AS figures
MATCH (p:Pantheon) WITH figures, count(p) AS pantheons
MATCH ()-[r]->() RETURN figures, pantheons, count(r) AS links`;
