import { Cluster } from '../components/Cluster';
import { Tyres } from '../components/Tyres';
import { Timing } from '../components/Timing';
import { Traces } from '../components/Traces';
import { TrackMap } from '../components/TrackMap';
import { Standings } from '../components/Standings';

export function Live() {
  return (
    <main className="live-grid">
      <section className="col col-left">
        <Cluster />
        <Tyres />
      </section>
      <section className="col col-center">
        <Timing />
        <Traces />
      </section>
      <section className="col col-right">
        <TrackMap />
        <Standings />
      </section>
    </main>
  );
}
