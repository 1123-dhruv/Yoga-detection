import { POSE_LANDMARKS } from '@mediapipe/pose';

/**
 * Calculates the angle between three points (a, b, c) where b is the vertex.
 * @param {Object} a - First point {x, y, z}
 * @param {Object} b - Second point (vertex) {x, y, z}
 * @param {Object} c - Third point {x, y, z}
 * @returns {number} Angle in degrees
 */
export const calculateAngle = (a, b, c) => {
    if (!a || !b || !c) return 0;

    const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
    let angle = Math.abs((radians * 180.0) / Math.PI);

    if (angle > 180.0) {
        angle = 360.0 - angle;
    }

    return angle;
};

// ============================================================================
// POSE DETECTION ACCURACY IMPROVEMENTS
// ============================================================================

// Pose history for temporal validation
const POSE_HISTORY_SIZE = 7; // Track last 7 frames
const POSE_CONFIDENCE_THRESHOLD = 0.5; // Minimum confidence to display pose
const TRANSITION_THRESHOLD = 20; // Angle change threshold to detect transitions
const poseHistory = [];
let lastAngles = null;

// Create smoother outside the function so history persists
const TOLERANCE_STRICT = 15; // For precise poses like standing
const TOLERANCE_MODERATE = 20; // For balanced poses
const TOLERANCE_LENIENT = 25; // For complex/transitional poses

const createSmoother = (windowSize = 5) => {
    const history = {};
    return (key, value) => {
        if (!history[key]) history[key] = [];
        history[key].push(value);
        if (history[key].length > windowSize) history[key].shift();
        const sum = history[key].reduce((a, b) => a + b, 0);
        return sum / history[key].length;
    };
};
const smooth = createSmoother();
const within = (angle, target, tolerance = TOLERANCE_STRICT) => Math.abs(angle - target) <= tolerance;

// ============================================================================
// IDEAL POSE ANGLE DEFINITIONS
// ============================================================================

/**
 * Defines ideal angle ranges for each supported yoga pose
 * Each pose specifies target angles and tolerances for key joints
 */
const IDEAL_POSE_ANGLES = {
    'Pranamasana (Prayer Pose)': {
        leftElbow: { target: 45, tolerance: TOLERANCE_MODERATE, label: 'left elbow' },
        rightElbow: { target: 45, tolerance: TOLERANCE_MODERATE, label: 'right elbow' },
        leftKnee: { target: 175, tolerance: TOLERANCE_STRICT, label: 'left knee' },
        rightKnee: { target: 175, tolerance: TOLERANCE_STRICT, label: 'right knee' },
    },
    'Hasta Uttanasana (Raised Arms Pose)': {
        leftShoulder: { target: 175, tolerance: TOLERANCE_STRICT, label: 'left shoulder' },
        rightShoulder: { target: 175, tolerance: TOLERANCE_STRICT, label: 'right shoulder' },
        leftElbow: { target: 178, tolerance: TOLERANCE_STRICT, label: 'left elbow' },
        rightElbow: { target: 178, tolerance: TOLERANCE_STRICT, label: 'right elbow' },
        leftWaist: { target: 175, tolerance: TOLERANCE_MODERATE, label: 'waist' },
        leftKnee: { target: 178, tolerance: TOLERANCE_STRICT, label: 'left knee' },
        rightKnee: { target: 178, tolerance: TOLERANCE_STRICT, label: 'right knee' },
    },
    'Padahastasana (Hand to Foot Pose)': {
        leftWaist: { target: 60, tolerance: TOLERANCE_LENIENT, label: 'waist' },
        rightWaist: { target: 60, tolerance: TOLERANCE_LENIENT, label: 'waist' },
        leftKnee: { target: 178, tolerance: TOLERANCE_STRICT, label: 'left knee' },
        rightKnee: { target: 178, tolerance: TOLERANCE_STRICT, label: 'right knee' },
    },
    'Ashwa Sanchalanasana (Equestrian Pose)': {
        // Lunge pose - either left or right leg forward
        leftKnee: { target: 120, tolerance: TOLERANCE_LENIENT, label: 'front knee', optional: true },
        rightKnee: { target: 120, tolerance: TOLERANCE_LENIENT, label: 'front knee', optional: true },
        leftWaist: { target: 90, tolerance: TOLERANCE_LENIENT, label: 'back hip', optional: true },
        rightWaist: { target: 90, tolerance: TOLERANCE_LENIENT, label: 'back hip', optional: true },
    },
    'Phalakasana (Plank Pose)': {
        leftElbow: { target: 178, tolerance: TOLERANCE_STRICT, label: 'left elbow' },
        rightElbow: { target: 178, tolerance: TOLERANCE_STRICT, label: 'right elbow' },
        leftShoulder: { target: 90, tolerance: TOLERANCE_MODERATE, label: 'left shoulder' },
        rightShoulder: { target: 90, tolerance: TOLERANCE_MODERATE, label: 'right shoulder' },
        leftWaist: { target: 178, tolerance: TOLERANCE_STRICT, label: 'hips' },
        rightWaist: { target: 178, tolerance: TOLERANCE_STRICT, label: 'hips' },
        leftKnee: { target: 175, tolerance: TOLERANCE_STRICT, label: 'left knee' },
        rightKnee: { target: 175, tolerance: TOLERANCE_STRICT, label: 'right knee' },
    },
    'Bhujangasana (Cobra Pose)': {
        leftShoulder: { target: 140, tolerance: TOLERANCE_MODERATE, label: 'left shoulder' },
        rightShoulder: { target: 140, tolerance: TOLERANCE_MODERATE, label: 'right shoulder' },
        leftElbow: { target: 170, tolerance: TOLERANCE_MODERATE, label: 'left elbow' },
        rightElbow: { target: 170, tolerance: TOLERANCE_MODERATE, label: 'right elbow' },
        leftWaist: { target: 165, tolerance: TOLERANCE_MODERATE, label: 'back arch' },
    },
    'Adho Mukha Svanasana (Downward Dog)': {
        leftShoulder: { target: 175, tolerance: TOLERANCE_STRICT, label: 'left shoulder' },
        rightShoulder: { target: 175, tolerance: TOLERANCE_STRICT, label: 'right shoulder' },
        leftElbow: { target: 178, tolerance: TOLERANCE_STRICT, label: 'left elbow' },
        rightElbow: { target: 178, tolerance: TOLERANCE_STRICT, label: 'right elbow' },
        leftWaist: { target: 95, tolerance: TOLERANCE_MODERATE, label: 'hips' },
        leftKnee: { target: 178, tolerance: TOLERANCE_STRICT, label: 'left knee' },
        rightKnee: { target: 178, tolerance: TOLERANCE_STRICT, label: 'right knee' },
    },
    'Vrksasana (Tree Pose)': {
        // Standing leg should be straight, bent leg varies
        leftKnee: { target: 175, tolerance: TOLERANCE_STRICT, label: 'standing leg', optional: true },
        rightKnee: { target: 175, tolerance: TOLERANCE_STRICT, label: 'standing leg', optional: true },
    },
    'Virabhadrasana II (Warrior II)': {
        leftWaist: { target: 150, tolerance: TOLERANCE_MODERATE, label: 'torso' },
        leftShoulder: { target: 90, tolerance: TOLERANCE_MODERATE, label: 'left shoulder' },
        rightShoulder: { target: 90, tolerance: TOLERANCE_MODERATE, label: 'right shoulder' },
        // One knee bent, one straight
        leftKnee: { target: 110, tolerance: TOLERANCE_LENIENT, label: 'front knee', optional: true },
        rightKnee: { target: 110, tolerance: TOLERANCE_LENIENT, label: 'front knee', optional: true },
    },
};

/**
 * Validates pose angles and returns corrections needed
 * @param {Object} currentAngles - Current measured angles
 * @param {string} poseName - Name of detected pose
 * @returns {Object} { isCorrect: boolean, corrections: Array }
 */
export const validatePoseAngles = (currentAngles, poseName) => {
    const idealAngles = IDEAL_POSE_ANGLES[poseName];

    if (!idealAngles) {
        // No ideal angles defined for this pose
        return { isCorrect: true, corrections: [], accuracy: 100 };
    }

    const corrections = [];
    let totalError = 0;
    let jointCount = 0;

    Object.keys(idealAngles).forEach(joint => {
        const ideal = idealAngles[joint];
        const current = currentAngles[joint];

        if (current === undefined || current === null) return;

        const error = Math.abs(current - ideal.target);

        // Only count as error if outside tolerance
        if (error > ideal.tolerance) {
            const direction = current < ideal.target ? 'more' : 'less';
            const action = getJointAction(joint, direction);

            corrections.push({
                joint: ideal.label,
                error: Math.round(error),
                action: action,
                severity: error > ideal.tolerance * 2 ? 'high' : 'medium'
            });
        }

        totalError += error;
        jointCount++;
    });

    // Calculate accuracy percentage
    const maxPossibleError = jointCount * 180; // Max error per joint is 180 degrees
    const accuracy = Math.max(0, Math.round(100 - (totalError / maxPossibleError) * 100));

    return {
        isCorrect: corrections.length === 0,
        corrections: corrections.sort((a, b) => b.error - a.error).slice(0, 3), // Top 3 corrections
        accuracy: accuracy
    };
};

/**
 * Generates human-readable action for joint correction
 * @param {string} joint - Joint name (e.g., 'leftElbow')
 * @param {string} direction - 'more' or 'less'
 * @returns {string} Action description
 */
const getJointAction = (joint, direction) => {
    const actions = {
        leftElbow: direction === 'more' ? 'Bend your left elbow more' : 'Straighten your left elbow',
        rightElbow: direction === 'more' ? 'Bend your right elbow more' : 'Straighten your right elbow',
        leftShoulder: direction === 'more' ? 'Raise your left arm higher' : 'Lower your left arm',
        rightShoulder: direction === 'more' ? 'Raise your right arm higher' : 'Lower your right arm',
        leftKnee: direction === 'more' ? 'Bend your left knee more' : 'Straighten your left knee',
        rightKnee: direction === 'more' ? 'Bend your right knee more' : 'Straighten your right knee',
        leftWaist: direction === 'more' ? 'Bend forward more at the hips' : 'Stand more upright',
        rightWaist: direction === 'more' ? 'Bend forward more at the hips' : 'Stand more upright',
    };

    return actions[joint] || `Adjust your ${joint}`;
};

/**
 * Generates user-friendly feedback from corrections
 * @param {Array} corrections - Array of correction objects
 * @param {number} accuracy - Accuracy percentage
 * @returns {string} Feedback message
 */
export const generateAngleFeedback = (corrections, accuracy) => {
    if (corrections.length === 0) {
        return '✓ Perfect form!';
    }

    if (accuracy >= 85) {
        return `Good! (${accuracy}%) Try: ${corrections[0].action.toLowerCase()}`;
    }

    if (accuracy >= 70) {
        const topTwo = corrections.slice(0, 2).map(c => c.action.toLowerCase()).join(', ');
        return `Keep going! (${accuracy}%) ${topTwo}`;
    }

    const topCorrections = corrections.slice(0, 2).map(c => c.action).join(' and ');
    return `Adjust form (${accuracy}%): ${topCorrections}`;
};

/**
 * Detects if user is transitioning between poses based on rapid angle changes
 * @param {Object} currentAngles - Current frame angles
 * @returns {boolean} True if transitioning
 */
const isTransitioning = (currentAngles) => {
    if (!lastAngles) {
        lastAngles = currentAngles;
        return false;
    }

    // Calculate total angle change
    let totalChange = 0;
    const angleKeys = Object.keys(currentAngles);
    angleKeys.forEach(key => {
        totalChange += Math.abs(currentAngles[key] - (lastAngles[key] || 0));
    });

    lastAngles = currentAngles;

    // If average change per angle is above threshold, user is moving
    const avgChange = totalChange / angleKeys.length;
    return avgChange > TRANSITION_THRESHOLD;
};

/**
 * Validates pose detection using history - only confirm if detected consistently
 * @param {string} detectedPose - Currently detected pose
 * @returns {string} Validated pose name
 */
const validatePoseWithHistory = (detectedPose) => {
    // Add to history
    poseHistory.push(detectedPose);
    if (poseHistory.length > POSE_HISTORY_SIZE) {
        poseHistory.shift();
    }

    // Count occurrences in history
    const poseCounts = {};
    poseHistory.forEach(pose => {
        poseCounts[pose] = (poseCounts[pose] || 0) + 1;
    });

    // Find most common pose in history
    let mostCommonPose = detectedPose;
    let maxCount = 0;
    Object.keys(poseCounts).forEach(pose => {
        if (poseCounts[pose] > maxCount) {
            maxCount = poseCounts[pose];
            mostCommonPose = pose;
        }
    });

    // Only confirm if pose appears in at least 50% of recent frames
    const confirmationThreshold = Math.ceil(POSE_HISTORY_SIZE / 2);
    if (maxCount >= confirmationThreshold) {
        return mostCommonPose;
    }

    // Return previous confirmed pose if available
    return poseHistory.length > 0 ? poseHistory[poseHistory.length - 2] || "Waiting for pose..." : "Waiting for pose...";
};

/**
 * Classifies the pose based on landmarks.
 * @param {Array} landmarks - Array of landmark objects from MediaPipe
 * @returns {Object} Detected pose with corrections {pose: string, corrections: Array, accuracy: number}
 */
export const classifyPose = (landmarks) => {
    if (!landmarks || landmarks.length === 0) {
        return {
            pose: "Waiting for pose...",
            corrections: [],
            accuracy: 0
        };
    }

    // Helper to get landmark by name
    const getL = (index) => landmarks[index];

    // Calculate key angles (with smoothing)
    // Note: MediaPipe JS landmarks are normalized [0, 1]. 
    // The Python code used pixel coordinates but atan2 works with relative coordinates too.

    // --- Pose Classification Logic (Ported from yoga_angle.py) ---

    // Smoothed angles
    const leftElbowAngle = smooth('leftElbow', calculateAngle(
        getL(POSE_LANDMARKS.LEFT_SHOULDER),
        getL(POSE_LANDMARKS.LEFT_ELBOW),
        getL(POSE_LANDMARKS.LEFT_WRIST)
    ));
    const rightElbowAngle = smooth('rightElbow', calculateAngle(
        getL(POSE_LANDMARKS.RIGHT_SHOULDER),
        getL(POSE_LANDMARKS.RIGHT_ELBOW),
        getL(POSE_LANDMARKS.RIGHT_WRIST)
    ));
    const leftShoulderAngle = smooth('leftShoulder', calculateAngle(
        getL(POSE_LANDMARKS.LEFT_HIP),
        getL(POSE_LANDMARKS.LEFT_SHOULDER),
        getL(POSE_LANDMARKS.LEFT_ELBOW)
    ));
    const rightShoulderAngle = smooth('rightShoulder', calculateAngle(
        getL(POSE_LANDMARKS.RIGHT_HIP),
        getL(POSE_LANDMARKS.RIGHT_SHOULDER),
        getL(POSE_LANDMARKS.RIGHT_ELBOW)
    ));
    const leftKneeAngle = smooth('leftKnee', calculateAngle(
        getL(POSE_LANDMARKS.LEFT_HIP),
        getL(POSE_LANDMARKS.LEFT_KNEE),
        getL(POSE_LANDMARKS.LEFT_ANKLE)
    ));
    const rightKneeAngle = smooth('rightKnee', calculateAngle(
        getL(POSE_LANDMARKS.RIGHT_HIP),
        getL(POSE_LANDMARKS.RIGHT_KNEE),
        getL(POSE_LANDMARKS.RIGHT_ANKLE)
    ));
    const leftWaistAngle = smooth('leftWaist', calculateAngle(
        getL(POSE_LANDMARKS.LEFT_SHOULDER),
        getL(POSE_LANDMARKS.LEFT_HIP),
        getL(POSE_LANDMARKS.LEFT_KNEE)
    ));
    const rightWaistAngle = smooth('rightWaist', calculateAngle(
        getL(POSE_LANDMARKS.RIGHT_SHOULDER),
        getL(POSE_LANDMARKS.RIGHT_HIP),
        getL(POSE_LANDMARKS.RIGHT_KNEE)
    ));

    // Store all angles for transition detection
    const currentAngles = {
        leftElbow: leftElbowAngle,
        rightElbow: rightElbowAngle,
        leftShoulder: leftShoulderAngle,
        rightShoulder: rightShoulderAngle,
        leftKnee: leftKneeAngle,
        rightKnee: rightKneeAngle,
        leftWaist: leftWaistAngle,
        rightWaist: rightWaistAngle
    };

    // Check if user is transitioning between poses
    if (isTransitioning(currentAngles)) {
        console.log('⚡ Transitioning between poses...');
        return {
            pose: 'Transitioning...',
            corrections: [],
            accuracy: 0
        };
    }

    // Debug logging (comment out in production)
    console.log('Angles:', {
        leftElbow: leftElbowAngle.toFixed(1),
        rightElbow: rightElbowAngle.toFixed(1),
        leftShoulder: leftShoulderAngle.toFixed(1),
        rightShoulder: rightShoulderAngle.toFixed(1),
        leftKnee: leftKneeAngle.toFixed(1),
        rightKnee: rightKneeAngle.toFixed(1),
        leftWaist: leftWaistAngle.toFixed(1),
        rightWaist: rightWaistAngle.toFixed(1)
    });

    // Pose rules - following original Python logic more closely
    // Note: Detection order matters - check more specific poses first

    let detectedPose = null;

    // Pranamasana (Prayer Pose) - Elbows bent (< 90°), matching original Python
    if (leftElbowAngle < 90 && rightElbowAngle < 90) {
        console.log('✓ Detected: Pranamasana');
        detectedPose = 'Pranamasana (Prayer Pose)';
    }

    // Hasta Uttanasana (Raised Arms Pose) - Arms straight up
    else if (
        leftShoulderAngle > 160 && rightShoulderAngle > 160 &&
        leftElbowAngle > 170 && rightElbowAngle > 170 &&
        leftWaistAngle > 160 && rightWaistAngle > 160 &&
        leftKneeAngle > 170 && rightKneeAngle > 170
    ) {
        console.log('✓ Detected: Hasta Uttanasana');
        detectedPose = 'Hasta Uttanasana (Raised Arms Pose)';
    }

    // Padahastasana (Hand to Foot Pose) - Forward fold
    else if (
        leftWaistAngle < 90 && rightWaistAngle < 90 &&
        leftKneeAngle > 170 && rightKneeAngle > 170
    ) {
        console.log('✓ Detected: Padahastasana');
        detectedPose = 'Padahastasana (Hand to Foot Pose)';
    }

    // Ashwa Sanchalanasana (Equestrian Pose) - Lunge (following Python exactly)
    else if (leftKneeAngle > 110 && rightWaistAngle < 100) {
        console.log('✓ Detected: Ashwa Sanchalanasana');
        detectedPose = 'Ashwa Sanchalanasana (Equestrian Pose)';
    }
    else if (rightKneeAngle > 110 && leftWaistAngle < 100) {
        console.log('✓ Detected: Ashwa Sanchalanasana');
        detectedPose = 'Ashwa Sanchalanasana (Equestrian Pose)';
    }

    // Dandasana/Plank (Stick Pose) - Following Python logic
    else if (
        leftElbowAngle > 170 && rightElbowAngle > 170 &&
        leftShoulderAngle < 150 && rightShoulderAngle < 150 &&
        leftWaistAngle > 170 && rightWaistAngle > 170 &&
        leftKneeAngle > 160 && rightKneeAngle > 160
    ) {
        console.log('✓ Detected: Dandasana/Plank');
        detectedPose = 'Phalakasana (Plank Pose)';
    }

    // Ashtanga Namaskara - Following Python logic
    else if (
        leftElbowAngle > 170 && rightElbowAngle > 170 &&
        leftShoulderAngle < 150 && rightShoulderAngle < 150 &&
        leftWaistAngle > 170 && rightWaistAngle > 170 &&
        leftKneeAngle < 160 && rightKneeAngle < 160
    ) {
        console.log('✓ Detected: Ashtanga Namaskara');
        detectedPose = 'Ashtanga Namaskara';
    }

    // Bhujangasana (Cobra Pose) - Following Python logic
    else if (
        leftShoulderAngle > 120 && rightShoulderAngle > 120 &&
        leftElbowAngle > 160 && rightElbowAngle > 160 &&
        leftWaistAngle > 150 && rightWaistAngle > 150
    ) {
        console.log('✓ Detected: Bhujangasana');
        detectedPose = 'Bhujangasana (Cobra Pose)';
    }

    // Adho Mukha Svanasana (Downward Dog) - Following Python logic
    else if (
        leftShoulderAngle > 160 && rightShoulderAngle > 160 &&
        leftElbowAngle > 170 && rightElbowAngle > 170 &&
        leftWaistAngle > 80 && leftWaistAngle < 110 &&
        leftKneeAngle > 170 && rightKneeAngle > 170
    ) {
        console.log('✓ Detected: Adho Mukha Svanasana');
        detectedPose = 'Adho Mukha Svanasana (Downward Dog)';
    }

    // Vrksasana (Tree Pose)
    else if (
        (leftKneeAngle > 165 && rightKneeAngle < 100) ||
        (rightKneeAngle > 165 && leftKneeAngle < 100)
    ) {
        console.log('✓ Detected: Vrksasana');
        detectedPose = 'Vrksasana (Tree Pose)';
    }

    // Virabhadrasana II (Warrior II)
    else if (
        leftWaistAngle > 90 && rightWaistAngle > 90 &&
        ((leftKneeAngle < 130 && rightKneeAngle > 160) ||
            (rightKneeAngle < 130 && leftKneeAngle > 160)) &&
        leftShoulderAngle > 70 && rightShoulderAngle > 70
    ) {
        console.log('✓ Detected: Virabhadrasana II');
        detectedPose = 'Virabhadrasana II (Warrior II)';
    }

    // Standing neutral - only if legs very straight and upright
    else if (
        leftKneeAngle > 170 && rightKneeAngle > 170 &&
        leftWaistAngle > 170 && rightWaistAngle > 170 &&
        leftElbowAngle > 150 // Arms relaxed/down
    ) {
        detectedPose = 'Standing - Ready for pose';
    }

    // If no pose matched
    else {
        detectedPose = 'Unknown Pose';
    }

    // Validate pose using history to prevent flickering
    const validatedPose = validatePoseWithHistory(detectedPose);
    console.log(`📊 Detected: ${detectedPose} → Validated: ${validatedPose}`);

    // Get angle validation for the validated pose
    const validation = validatePoseAngles(currentAngles, validatedPose);
    const feedbackMessage = generateAngleFeedback(validation.corrections, validation.accuracy);

    return {
        pose: validatedPose,
        corrections: validation.corrections,
        accuracy: validation.accuracy,
        feedback: feedbackMessage
    };
};

