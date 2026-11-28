import fs from "node:fs";

/** Replace a closed database directory, retaining both copies if opening fails. */
export async function swapDatabaseDirectory(dir: string, prepared: string, previous: string, open: () => Promise<void>) {
  if (fs.existsSync(previous)) throw new Error(`Вече съществува папка за предишната база: ${previous}`);
  let movedPrevious = false;
  let movedPrepared = false;
  try {
    if (fs.existsSync(dir)) {
      fs.renameSync(dir, previous);
      movedPrevious = true;
    }
    fs.renameSync(prepared, dir);
    movedPrepared = true;
    await open();
  } catch (error) {
    try {
      if (movedPrepared) fs.renameSync(dir, prepared);
      if (movedPrevious) fs.renameSync(previous, dir);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], `Възстановяването и връщането назад не успяха. Проверете папките ${dir}, ${prepared} и ${previous}.`);
    }
    throw error;
  }
}
