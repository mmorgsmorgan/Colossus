import './style.css';
import './controller.js';
window.__colossusLoading?.stage('Downloading graphics…');
import('./main.js').catch(error=>{
  console.error('Colossus could not load',error);
  window.__colossusLoading?.fail('The world could not finish starting. Please retry.',error);
});
