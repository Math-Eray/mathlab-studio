import { loadSettings, ProviderRegistry } from '../src/providers/registry.ts';
import { hasSecret } from '../src/util/system.ts';
console.log('app password in Keychain:', await hasSecret('email_app_password'));
const reg = new ProviderRegistry(loadSettings());
console.log('health:', JSON.stringify(await reg.get('muse-email').health_check()));
