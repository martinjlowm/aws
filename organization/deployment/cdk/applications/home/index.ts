import { OrganizationalUnit, type OrganizationalUnitProps } from '@pepperize/cdk-organizations';
import type { Construct } from 'constructs';

import Account from '../../account';

export default class extends OrganizationalUnit {
  constructor(scope: Construct, props: Pick<OrganizationalUnitProps, 'parent'>) {
    super(scope, 'Home', {
      organizationalUnitName: 'Home',
      parent: props.parent,
    });

    // The bucket and the distribution that serve Waterline.
    new Account(scope, 'Waterline', {
      accountName: 'waterline-web',
      parent: this,
    });
  }
}
