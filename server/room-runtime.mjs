import {createRoomService} from './rooms.mjs';
import {createStore} from './store.mjs';

let service;
export function getRoomService() {
  service ??= createRoomService({store:createStore()});
  return service;
}
