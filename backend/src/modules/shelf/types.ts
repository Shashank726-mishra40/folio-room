export interface ShelfItemDto {
  bookId: string;
  bookSlug: string;
  bookTitle: string;
  authorDisplayName: string;
  preferredFormatId: string | null;
  spineColour: string;
  coverUrl: string | null;
  addedAt: string;
}
