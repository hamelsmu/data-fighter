// Keep the deciding play with the round. The guest may skip the frame on which it landed.
export function showRoundCard(list, match) {
  const rows = (match.roundResults ?? []).map((round, index) => {
    const row = document.createElement('li');
    const number = document.createElement('small');
    const winner = document.createElement('b');
    const finish = document.createElement('span');
    number.textContent = 'R' + (index + 1);
    winner.textContent = 'P' + (round.winner + 1) + ' · ' + match.fighters[round.winner].name.split(' ')[0];
    finish.textContent = round.finish === 'time' ? 'Time · ' + round.hp.join('–') + ' HP'
      : (round.sudden ? 'Sudden death' : 'KO') + (round.move ? ' · ' + round.move : '');
    row.append(number, winner, finish);
    return row;
  });
  list.replaceChildren(...rows);
}

// Room updates can reach this screen through a poll or through the button's own request.
export function wireRematch(client, rematch, roomButton, status, isCurrent) {
  const id = client.room.matchId;
  let pending = false;
  let failure;
  function update(room) {
    if (!isCurrent() || room?.matchId !== id) return;
    const voted = room.rematchVotes[room.side];
    rematch.disabled = pending || voted;
    rematch.textContent = voted ? 'Rematch requested' : 'Rematch';
    roomButton.disabled = pending;
    if (voted && failure?.action === client.requestRematch) failure = null;
    status.textContent = failure?.message || (voted ? 'Waiting for your opponent.' :
      room.rematchVotes[1 - room.side] ? 'Your opponent wants a rematch.' : '');
  }
  async function request(action) {
    if (pending || !isCurrent() || client.room?.matchId !== id) return;
    pending = true;
    failure = null;
    update(client.room);
    try { await action(id); }
    catch (cause) { failure = {action, message:cause.message || 'Could not reach the room. Try again.'}; }
    finally {
      pending = false;
      update(client.room);
    }
  }
  rematch.onclick = () => request(client.requestRematch);
  roomButton.onclick = () => request(client.returnToRoom);
  update(client.room);
  return update;
}
