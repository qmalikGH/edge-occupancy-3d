/** Which parts of the building are there in which view. Pure. */

export interface ViewState {
  /** The floor being looked at; null: the whole building. */
  floor: number | null;
  /** 0: the storeys lie on each other … 1: apart. */
  opened: number;
  /** The floor being looked at is there in full quality. */
  close: boolean;
}

/** The simple rooms, people and desks of a storey. With a floor open, the building below it closes as soon as it lies still. */
export const simpleIsThere = (level: number, { floor, opened, close }: ViewState): boolean =>
  (floor === null ? opened > 0 : level < floor ? opened > 0 : level === floor && !close);

/** Facade, glass and ceiling of a storey. */
export const facadeIsThere = (level: number, { floor, opened }: ViewState): boolean => opened === 0 && (floor === null || level < floor);

/** Storeys above the one being looked at are taken off. */
export const storeyIsThere = (level: number, { floor }: ViewState): boolean => floor === null || level <= floor;
