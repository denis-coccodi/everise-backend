import {EmailSender} from '../email';
import {NotificationsService} from '../notifications';
import {UsersService, displayName, escapeHtml} from '../users';
import {AlertNotice} from './market-alert-checks';
import {MarketAlertDoc, CheapestListing} from './market-alert-model';
import {marketRegions} from './market-regions';

// What a member hears when their alert goes off: a notification, and an
// email when they asked for one and their address is confirmed.
function alertNotice(
  notifications: NotificationsService,
  users: UsersService,
  emailSender: EmailSender | undefined,
  baseUrl: string,
): AlertNotice {
  return async (alert, hit) => {
    const where = worldOf(hit.world);
    await notifications.marketAlert(alert.userId, {
      alertId: alert.id,
      item: {id: alert.item.id, name: alert.item.name, icon: alert.item.icon},
      price: hit.price,
      quantity: hit.quantity,
      world: where?.world ?? String(hit.world),
      maxPrice: alert.maxPrice,
    });
    if (!alert.email || !emailSender) return;
    const user = await users.getUserById(alert.userId);
    if (!user?.emailConfirmed) return;
    const link =
      `${baseUrl}/market-history?item=${alert.item.id}` +
      (where ? `&region=${where.region}` : '');
    try {
      await emailSender.send({
        to: user.email,
        ...alertEmail(alert, hit, where?.world, link, displayName(user)),
      });
    } catch (error) {
      console.error('Market alerts: the email was not sent', error);
    }
  };
}

function alertEmail(
  alert: MarketAlertDoc,
  hit: CheapestListing,
  world: string | undefined,
  link: string,
  name: string,
) {
  const gil = (amount: number) => `${amount.toLocaleString('en-US')} gil`;
  const lines = [
    `${name}, ${alert.item.name} is on the market board for ${gil(hit.price)} each` +
      ` (${hit.quantity} of them)${world ? ` on ${world}` : ''}.` +
      ` Your alert was for ${gil(alert.maxPrice)} or less.`,
    "The alert won't tell you again until the price has gone back above that." +
      ' You can change or delete it on the market history page.',
  ];
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1b2a4a;line-height:1.5">
<p>${escapeHtml(lines[0])}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;border-radius:6px;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:bold">See its prices</a></p>
<p style="font-size:13px;color:#4b5563">${escapeHtml(lines[1])}</p>
</body></html>`;
  return {
    subject: `${alert.item.name}: ${gil(hit.price)}${world ? ` on ${world}` : ''}`,
    text: `${lines[0]}\n\n${link}\n\n${lines[1]}\n`,
    html,
  };
}

// A world's name and its region's id, by the game's world id.
function worldOf(id: number) {
  for (const region of marketRegions()) {
    for (const dataCentre of region.dataCentres) {
      const world = dataCentre.worlds.find(world => world.id === id);
      if (world) return {world: world.name, region: region.id};
    }
  }
  return undefined;
}

export {alertNotice};
