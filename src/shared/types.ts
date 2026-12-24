// TEAM_002: shared API response DTOs
// TEAM_003: add List DTO and response types
// TEAM_005: add aggregated openCount to ListDto
export interface UserDto {
  id: string;
  email: string;
  createdAt: string;
}

export interface AuthResponse {
  user: UserDto;
}

export interface ListDto {
  id: string;
  name: string;
  ownerId: string;
  isOwner: boolean;
  openCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ListsResponse {
  lists: ListDto[];
}

export interface ListResponse {
  list: ListDto;
}

// TEAM_004: Item DTO and response types
export interface ItemDto {
  id: string;
  listId: string;
  text: string;
  done: boolean;
  dueDate: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface ItemsResponse {
  items: ItemDto[];
}

export interface ItemResponse {
  item: ItemDto;
}

// TEAM_008: collaborator DTO and response types
export interface CollaboratorDto {
  userId: string;
  email: string;
  createdAt: string;
}

export interface CollaboratorsResponse {
  collaborators: CollaboratorDto[];
}

export interface CollaboratorResponse {
  collaborator: CollaboratorDto;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, string[]>;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}
