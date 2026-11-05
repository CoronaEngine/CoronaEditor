/** Canonical project and main-view service facade. */

import { editorApi } from '../api/editorApi.js';
import { appService } from './appService.js';

export const projectService = {
  OnInit: (projectPath = window.localStorage?.getItem('corona.activeProjectPath') || '') =>
    editorApi.main.onInit(projectPath),
  importResourceFileByDialog: (sceneName, fileType) =>
    editorApi.main.importResourceFile(sceneName, fileType),
  sceneSave: (sceneName, session) => editorApi.main.sceneSave(sceneName, session),
  setDragRegions: appService.setDragRegions,
  setCurrentTabDragRegions: appService.setCurrentTabDragRegions,
};
