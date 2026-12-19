import './styles/main.css';
import { BastionApp } from './ui/app';

const appRoot = document.getElementById('app');
if (appRoot) {
  new BastionApp(appRoot);
}
