import schemaJson from "./us-b1b2.ds160.json";
import {
  DS160_CHAPTER_IDS,
  type Ds160ChapterId,
  type Ds160Field,
  type Ds160Schema,
} from "./types";

export const US_B1B2_DS160_SCHEMA = schemaJson as Ds160Schema;

export function isDs160ChapterId(value: string): value is Ds160ChapterId {
  return (DS160_CHAPTER_IDS as readonly string[]).includes(value);
}

export function ds160FieldById(id: string, schema: Ds160Schema = US_B1B2_DS160_SCHEMA): Ds160Field | undefined {
  return schema.fields.find((field) => field.id === id);
}

export function fieldsForChapter(
  chapterId: Ds160ChapterId,
  schema: Ds160Schema = US_B1B2_DS160_SCHEMA,
): Ds160Field[] {
  return schema.fields.filter((field) => field.chapter === chapterId);
}

export function chapterById(chapterId: string, schema: Ds160Schema = US_B1B2_DS160_SCHEMA) {
  return schema.chapters.find((chapter) => chapter.id === chapterId);
}
