import { createRoot } from 'react-dom/client';
import 'uplot/dist/uPlot.min.css';
import './styles.css';
import './tw.css';
import { App } from './App';
import { connect } from './ws';

connect();
createRoot(document.getElementById('root')!).render(<App />);
