import { App } from '@martinjlowm/aws-constructs';

import { Deployment } from './stacks/deployment';
import { Dns } from './stacks/dns';
import { Site } from './stacks/site';

export default function (app = new App('waterline'), region = 'eu-west-1') {
  new Deployment(app, app.name, { region });

  const dns = new Dns(app, app.name);

  new Site(app, app.name, {
    region,
    zone: dns.zone,
    certificate: dns.certificate,
  });
}
