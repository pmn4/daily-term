import generalConceptSlugs from "../../general-concept-slugs.json";

const GENERAL_CONCEPT_SLUGS = new Set(generalConceptSlugs as string[]);

export function isGeneralConceptSlug(slug: string): boolean {
  return GENERAL_CONCEPT_SLUGS.has(slug);
}