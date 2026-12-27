// Neither of these keeps the program from reaching its end.
import('./unsettled-await.js');

(async () => {
    await new Promise(() => {});
})();

console.log('done');
