/** Which parts of the building are there in which view. Pure. */

export interface ViewState {
  /** The floor being looked at; null: the whole building. */
  floor: number | null;
  /** 0: the storeys lie on each other … 1: apart. */
  opened: number;
  /** The floor being looked at is shown in full quality. */
  fine: boolean;
}

/** The simple rooms, people and desks of a storey. */
export const simpleIsThere = (level: number, { floor, opened, fine }: ViewState): boolean =>
  (floor === null || level <= floor) && !(fine && (level === floor || opened === 0)); // below the fine floor the building is closed once it lies still

/** Facade, glass and ceiling of a storey. */
export const facadeIsThere = (level: number, { floor, opened }: ViewState): boolean => opened === 0 && (floor === null || level < floor);

/** Storeys above the one being looked at are taken off. */
export const storeyIsThere = (level: number, { floor }: ViewState): boolean => floor === null || level <= floor;
