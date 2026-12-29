import React from 'react';
import { Spinner } from 'react-bootstrap';
import './Loading.scss';

function Loading() {
	return (
		<div className="loading">
			<div className="inner-tube">
				<Spinner variant="secondary" style={{ 'width': '3rem', 'height': '3rem' }} />
			</div>
		</div>
	);
}

export default Loading;
